<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Date;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Http\Exceptions\HttpAccessDeniedException;
use Fisharebest\Webtrees\Http\Exceptions\HttpBadRequestException;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\MediaFile;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\LinkedRecordService;
use Fisharebest\Webtrees\Services\MediaFileService;
use Fisharebest\Webtrees\Services\PendingChangesService;
use Fisharebest\Webtrees\Tree;

use function array_diff_key;
use function array_filter;
use function array_key_first;
use function array_map;
use function array_shift;
use function array_slice;
use function explode;
use function implode;
use function in_array;
use function max;
use function mb_substr;
use function pathinfo;
use function preg_match;
use function preg_replace;
use function preg_split;
use function str_contains;
use function str_replace;
use function str_starts_with;
use function strlen;
use function substr;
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
     * Makes this photo the main one of a person. webtrees shows the first photo of a record.
     */
    public function setPortrait(Media $media, string $xref): void
    {
        $person = $this->person($media, $xref);
        $facts  = self::facts($person->gedcom());
        $links  = array_filter($facts, static fn (string $fact): bool => str_starts_with($fact, '1 OBJE @'));
        $chosen = array_filter($links, static fn (string $fact): bool => str_starts_with($fact . "\n", '1 OBJE @' . $media->xref() . "@\n"));

        if ($chosen === []) {
            throw new HttpBadRequestException();
        }

        $gedcom = implode("\n", [...array_diff_key($facts, $links), ...$chosen, ...array_diff_key($links, $chosen)]);

        if ($gedcom !== $person->gedcom()) {
            $person->updateRecord($gedcom, true);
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

    /**
     * Remembers that these photos look the same but are not.
     *
     * @param array<Media> $photos
     */
    public function markDifferent(array $photos): void
    {
        foreach ($photos as $index => $photo) {
            $known = (new Photo($photo))->values(Photo::DIFFERENT);

            foreach (array_slice($photos, $index + 1) as $other) {
                if (!in_array($other->xref(), $known, true)) {
                    $photo->createFact('1 ' . Photo::DIFFERENT . ' ' . $other->xref(), true);
                }
            }
        }
    }

    /**
     * Keeps one record for several versions of the same photo.
     *
     * The people, events and details of the others are moved to it, and so are their files: none is deleted.
     *
     * @param array<Media> $others
     */
    public function merge(Media $kept, array $others): void
    {
        $service = new LinkedRecordService();

        // Nothing is written if a single link has to stay.
        foreach ($others as $other) {
            $this->checkLinks($other);
        }

        foreach ($others as $other) {
            foreach ($service->allLinkedRecords($other) as $record) {
                $gedcom = self::moveLinks($record->gedcom(), $other->xref(), $kept->xref());

                if ($gedcom !== $record->gedcom()) {
                    $record->updateRecord($gedcom, true);
                }
            }

            $this->absorb($kept, $other);
            $other->deleteRecord();
        }
    }

    /**
     * Removes the photo from webtrees, with its links. The files stay on the disk: a manager can delete them
     * for good in the control panel of webtrees.
     */
    public function delete(Media $media): void
    {
        $this->checkLinks($media);

        foreach ((new LinkedRecordService())->allLinkedRecords($media) as $record) {
            $link   = 'OBJE @' . $media->xref() . '@';
            $facts  = array_filter(self::facts($record->gedcom()), static fn (string $fact): bool => !str_starts_with($fact . "\n", '1 ' . $link . "\n"));
            $gedcom = (string) preg_replace(['/\n2 ' . $link . '(\n[3-9] .*)*/', '/\n3 ' . $link . '(\n[4-9] .*)*/'], '', implode("\n", $facts));

            if ($gedcom !== $record->gedcom()) {
                $record->updateRecord($gedcom, true);
            }
        }

        $media->deleteRecord();
    }

    private function checkLinks(Media $media): void
    {
        if ((new LinkedRecordService())->allLinkedRecords($media)->contains(static fn ($record): bool => $record === null || !$record->canEdit())) {
            throw new HttpAccessDeniedException(I18N::translate('This photo is linked to somebody that you cannot change. Ask a manager to do it.'));
        }
    }

    /**
     * Adds a better version of the photo and shows it. The people, events and details do not move,
     * and the current file is kept as another version.
     *
     * @param int $turn Clockwise rotation from the current version, in degrees: the frames of the faces follow
     */
    public function addVersion(Media $media, string $name, string $extension, string $contents, int $turn): void
    {
        $file = $this->store($media->tree(), $name, $extension, $contents);

        $media->createFact($this->media_files->createMediaFileGedcom($file, $this->type(), I18N::translate('Other version of the photo'), ''), true);
        $media->createFact('1 ' . Photo::VERSION . ' ' . $file, true);
        $this->showVersion($media, $file);

        if ($turn !== 0) {
            $photo = new Photo($media);

            foreach ($photo->people() as ['person' => $person, 'box' => $box]) {
                if ($box !== null && $person->canEdit()) {
                    $this->addPerson($media, $person->xref(), self::turned($box, $turn));
                }
            }

            foreach ($photo->unknownFaces() as $id => $box) {
                $media->updateFact($id, '1 ' . Photo::FACE . ' ' . Photo::boxToGedcom(self::turned($box, $turn)), true);
            }
        }

        $this->pending_changes->acceptRecord($media);
    }

    /**
     * @param array<int,float> $box
     *
     * @return array<int,float>
     */
    private static function turned(array $box, int $turn): array
    {
        [$left, $top, $width, $height] = $box;

        return match ($turn) {
            90      => [max(0.0, 100 - $top - $height), $left, $height, $width],
            180     => [max(0.0, 100 - $left - $width), max(0.0, 100 - $top - $height), $width, $height],
            270     => [$top, max(0.0, 100 - $left - $width), $height, $width],
            default => $box,
        };
    }

    /**
     * Shows another version of the photo. The current one becomes a version in turn.
     */
    public function showVersion(Media $media, string $file): void
    {
        $photo = new Photo($media);
        $front = $photo->front()?->filename();

        if ($front === null || !in_array($file, $photo->values(Photo::VERSION), true)) {
            throw new HttpBadRequestException();
        }

        $title = $photo->title();
        $facts = array_map(
            static fn (string $fact): string => $fact === '1 ' . Photo::VERSION . ' ' . $file ? '1 ' . Photo::VERSION . ' ' . $front : $fact,
            self::facts($media->gedcom())
        );
        $first  = array_shift($facts);
        $chosen = array_filter($facts, static fn (string $fact): bool => str_starts_with($fact . "\n", '1 FILE ' . $file . "\n"));

        // The first file of the record is the one that webtrees shows too.
        $media->updateRecord(implode("\n", [$first, ...$chosen, ...array_diff_key($facts, $chosen)]), true);
        $this->setTitle($media, $title);
    }

    /**
     * The first line of a record, then its facts.
     *
     * @return array<int,string>
     */
    private static function facts(string $gedcom): array
    {
        return preg_split('/\n(?=1 )/', $gedcom) ?: [];
    }

    /**
     * Replaces the links to a photo. When both photos were already linked, one link remains.
     */
    private static function moveLinks(string $gedcom, string $from, string $to): string
    {
        $facts = self::facts($gedcom);
        $link  = '1 OBJE @' . $to . '@';

        foreach ($facts as $index => $fact) {
            if (str_starts_with($fact . "\n", '1 OBJE @' . $from . "@\n")) {
                $same = array_key_first(array_filter($facts, static fn (string $other): bool => str_starts_with($other . "\n", $link . "\n")));

                if ($same === null) {
                    $facts[$index] = $link . substr($fact, strlen('1 OBJE @' . $from . '@'));
                } else {
                    if (!str_contains($facts[$same], "\n2 " . Photo::FACE . ' ') && preg_match('/\n2 ' . Photo::FACE . ' .*/', $fact, $face) === 1) {
                        $facts[$same] .= $face[0];
                    }

                    unset($facts[$index]);
                }
            } elseif (preg_match('/\n2 OBJE @' . $to . '@/', $fact) === 1) {
                $facts[$index] = (string) preg_replace('/\n2 OBJE @' . $from . '@(\n[3-9] .*)*/', '', $fact);
            } else {
                $facts[$index] = (string) preg_replace('/(\n[2-9] OBJE) @' . $from . '@/', '$1 @' . $to . '@', $fact);
            }
        }

        return implode("\n", $facts);
    }

    /**
     * Copies what the other record knows and this one does not.
     */
    private function absorb(Media $kept, Media $other): void
    {
        $here  = new Photo($kept);
        $there = new Photo($other);
        $facts = self::facts($kept->gedcom());
        $files = $kept->mediaFiles()->map(static fn (MediaFile $file): string => $file->filename())->all();
        $back  = $there->back()?->filename();
        $title = $here->title() === '' ? $there->title() : '';
        $added = [];

        foreach (array_slice(self::facts($other->gedcom()), 1) as $fact) {
            [$line]  = explode("\n", $fact, 2);
            $parts   = explode(' ', $line, 3);
            $tag     = $parts[1];
            $value   = $parts[2] ?? '';
            $missing = !str_contains($kept->gedcom() . "\n", "\n1 " . $tag . ' ');

            switch ($tag) {
                case 'CHAN':
                case Photo::DIFFERENT:
                    break;

                case 'FILE':
                    if (!in_array($value, $files, true)) {
                        $replaced = $value === $back && $here->back() === null;
                        $added[]  = $replaced ? $fact : preg_replace('/\n2 TITL.*(?:\n[3-9] .*)*/', '', $fact) . "\n2 TITL " . I18N::translate('Other version of the photo');

                        if (!$replaced && !in_array($value, $there->values(Photo::VERSION), true)) {
                            $added[] = '1 ' . Photo::VERSION . ' ' . $value;
                        }
                    }
                    break;

                case Photo::BACK:
                    if ($here->back() === null) {
                        $added[] = $fact;
                    } elseif ($there->transcript() !== '' && $there->transcript() !== $here->transcript()) {
                        $added[] = '1 NOTE ' . str_replace("\n", "\n2 CONT ", $there->transcript());
                    }
                    break;

                case 'RESN':
                case Photo::DATE:
                case Photo::PLACE:
                case Photo::FACE:
                    if ($missing) {
                        $added[] = $fact;
                    }
                    break;

                default:
                    if (!in_array($fact, $facts, true)) {
                        $added[] = $fact;
                    }
            }
        }

        if ($added !== []) {
            $kept->updateRecord(implode("\n", [...$facts, ...$added]), true);
        }

        if ($title !== '') {
            $this->setTitle($kept, $title);
        }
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
