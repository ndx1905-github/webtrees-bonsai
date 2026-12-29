<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Date;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Http\Exceptions\HttpBadRequestException;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\MediaFileService;
use Fisharebest\Webtrees\Services\PendingChangesService;
use Fisharebest\Webtrees\Tree;

use function explode;
use function mb_substr;
use function pathinfo;
use function preg_replace;
use function str_replace;
use function trim;

use const PATHINFO_FILENAME;

/**
 * Every change that Bonsai makes to photos.
 *
 * All of them go through the webtrees methods, so that the access rules, the approval of changes
 * and the change log apply. The caller has already checked that the photo may be edited.
 */
final class PhotoEditor
{
    private const string FOLDER = 'photos/';

    public function __construct(
        private readonly MediaFileService $media_files,
        private readonly PendingChangesService $pending_changes,
    ) {
    }

    /**
     * @param string $extension Found from the contents of the image, never from its name
     */
    public function add(Tree $tree, string $name, string $extension, string $contents): Media
    {
        $file  = $this->store($tree, $name, $extension, $contents);
        $media = $tree->createMediaObject("0 @@ OBJE\n" . $this->media_files->createMediaFileGedcom($file, $this->type(), '', ''));

        // Like webtrees does, to keep the folder and the records consistent.
        $this->pending_changes->acceptRecord($media);

        return $media;
    }

    public function addBack(Media $media, string $name, string $extension, string $contents): void
    {
        $file = $this->store($media->tree(), $name, $extension, $contents);

        $media->createFact($this->media_files->createMediaFileGedcom($file, $this->type(), I18N::translate('Back of the photo'), ''), true);
        $media->createFact('1 ' . Photo::BACK . ' ' . $file, true);

        $this->pending_changes->acceptRecord($media);
    }

    public function setTranscript(Media $media, string $text): void
    {
        $fact = (new Photo($media))->fact(Photo::BACK) ?? throw new HttpBadRequestException();
        $text = Registry::elementFactory()->make('OBJE:NOTE')->canonical($text);

        [$gedcom] = explode("\n", $fact->gedcom(), 2);

        if ($text !== '') {
            $gedcom .= "\n2 NOTE " . str_replace("\n", "\n3 CONT ", $text);
        }

        $this->replace($media, $fact, $gedcom);
    }

    public function setTitle(Media $media, string $title): void
    {
        $front = (new Photo($media))->front();
        $title = Registry::elementFactory()->make('OBJE:FILE:TITL')->canonical(str_replace(["\r", "\n"], ' ', $title));
        $fact  = $media->facts(['FILE'], false, null, true)->first(static fn (Fact $fact): bool => $fact->id() === $front?->factId());

        if ($fact === null) {
            throw new HttpBadRequestException();
        }

        $gedcom = (string) preg_replace('/\n2 TITL.*(?:\n[3-9] .*)*/', '', $fact->gedcom());

        $this->replace($media, $fact, $gedcom . ($title === '' ? '' : "\n2 TITL " . $title));
    }

    public function setDate(Media $media, string $date): void
    {
        $date = Registry::elementFactory()->make('INDI:BIRT:DATE')->canonical($date);

        if ($date !== '' && !(new Date($date))->isOK()) {
            throw new HttpBadRequestException(I18N::translate('This date is not valid.'));
        }

        $this->setValue($media, Photo::DATE, $date);
    }

    public function setPlace(Media $media, string $place): void
    {
        $this->setValue($media, Photo::PLACE, Registry::elementFactory()->make('INDI:BIRT:PLAC')->canonical($place));
    }

    /**
     * Frames a face that nobody recognises yet.
     *
     * @param array<int,float> $box
     */
    public function addUnknownFace(Media $media, array $box): void
    {
        $media->createFact('1 ' . Photo::FACE . ' ' . Photo::boxToGedcom($box), true);
    }

    /**
     * Forgets a face: a person who was named (record identifier) or an unknown face (fact identifier).
     */
    public function removeFace(Media $media, string $face): void
    {
        foreach ($media->facts([Photo::FACE], false, null, true) as $fact) {
            if ($fact->id() === $face) {
                $media->deleteFact($face, true);

                return;
            }
        }

        $person = $this->person($media, $face);
        $link   = Photo::link($person, $media);

        if ($link !== null) {
            $person->deleteFact($link->id(), true);
        }
    }

    /**
     * Names a person on the photo, with or without a frame around the face.
     *
     * @param array<int,float>|null $box
     */
    public function addPerson(Media $media, string $xref, array|null $box): void
    {
        $person = $this->person($media, $xref);
        $link   = Photo::link($person, $media);
        $face   = $box === null ? '' : "\n2 " . Photo::FACE . ' ' . Photo::boxToGedcom($box);

        if ($link === null) {
            $person->createFact('1 OBJE @' . $media->xref() . '@' . $face, true);
        } elseif ($face !== '') {
            $this->replace($person, $link, preg_replace('/\n2 ' . Photo::FACE . ' .*/', '', $link->gedcom()) . $face);
        }
    }

    /**
     * Attaches the photo to an event of a person or a family, or detaches it.
     */
    public function linkEvent(Media $media, string $event, bool $link): void
    {
        [$xref, $fact_id] = explode(':', $event . ':', 3);

        $record = Registry::gedcomRecordFactory()->make($xref, $media->tree());
        $record = Auth::checkRecordAccess($record, true);
        $line   = "\n2 OBJE @" . $media->xref() . '@';
        $fact   = $record->facts([], false, null, true)->first(static fn (Fact $fact): bool => $fact->id() === $fact_id);

        if (!$fact instanceof Fact || !($record instanceof Individual || $record instanceof Family) || !$fact->canEdit()) {
            throw new HttpBadRequestException(I18N::translate('This event has changed. Reload the page.'));
        }

        $gedcom = (string) preg_replace('/' . $line . '(?:\n[3-9] .*)*(?=\n|$)/', '', $fact->gedcom());

        $this->replace($record, $fact, $gedcom . ($link ? $line : ''));
    }

    private function person(Media $media, string $xref): Individual
    {
        return Auth::checkIndividualAccess(Registry::individualFactory()->make($xref, $media->tree()), true);
    }

    private function setValue(Media $media, string $tag, string $value): void
    {
        $fact = (new Photo($media))->fact($tag);

        if ($fact === null && $value !== '') {
            $media->createFact('1 ' . $tag . ' ' . $value, true);
        } elseif ($fact !== null && $value === '') {
            $media->deleteFact($fact->id(), true);
        } elseif ($fact !== null) {
            $this->replace($media, $fact, '1 ' . $tag . ' ' . $value);
        }
    }

    private function replace(Media|Individual|Family $record, Fact $fact, string $gedcom): void
    {
        if ($gedcom !== $fact->gedcom()) {
            $record->updateFact($fact->id(), $gedcom, true);
        }
    }

    private function type(): string
    {
        return Registry::elementFactory()->make('OBJE:FILE:FORM:TYPE')->canonical('photo');
    }

    /**
     * Writes the file under a free name, close to the original one.
     */
    private function store(Tree $tree, string $name, string $extension, string $contents): string
    {
        $name = pathinfo(str_replace('\\', '/', $name), PATHINFO_FILENAME);
        $name = trim((string) preg_replace('/[^\p{L}\p{N}_-]+/u', '-', $name), '-');
        $name = $name === '' ? 'photo' : mb_substr($name, 0, 80);
        $disk = $tree->mediaFilesystem();
        $file = self::FOLDER . $name . '.' . $extension;

        for ($i = 2; $disk->fileExists($file); $i++) {
            $file = self::FOLDER . $name . '-' . $i . '.' . $extension;
        }

        $disk->write($file, $contents);

        return $file;
    }
}
