<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\Date;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\MediaFile;
use Fisharebest\Webtrees\Place;
use Fisharebest\Webtrees\Services\LinkedRecordService;
use Illuminate\Support\Collection;

use function array_map;
use function array_sum;
use function array_values;
use function count;
use function explode;
use function floatval;
use function html_entity_decode;
use function in_array;
use function max;
use function min;
use function pathinfo;
use function preg_match;
use function preg_replace;
use function sprintf;
use function str_contains;
use function str_replace;
use function strip_tags;
use function trim;

use const ENT_HTML5;
use const ENT_QUOTES;
use const PATHINFO_FILENAME;

/**
 * Reads one photo: a webtrees media object, with a few extra tags.
 *
 *   0 @M1@ OBJE               0 @I1@ INDI
 *   1 FILE front.jpg          1 OBJE @M1@
 *   1 FILE back.jpg           2 _FACE 12.50 30.10 8.00 10.20
 *   1 _BACK back.jpg
 *   2 NOTE Text written on the back
 *   1 _DATE JUN 1926
 *   1 _PLACE Dublin, Ireland
 *   1 _FACE 40.00 28.00 8.00 10.20      (somebody still to be named)
 *   1 FILE copy.jpg
 *   1 _VERSION copy.jpg                 (another version of the same photo, not shown)
 *   1 _DIFFERENT M7                     (looks like M7, but somebody checked: another photo)
 *
 * A face is a frame: left, top, width and height, in percent of the image.
 */
final class Photo
{
    public const string BACK  = '_BACK';
    public const string DATE  = '_DATE';
    public const string FACE  = '_FACE';
    public const string PLACE = '_PLACE';
    public const string VERSION   = '_VERSION';
    public const string DIFFERENT = '_DIFFERENT';

    /** @var Collection<int,Individual|Family>|null */
    private Collection|null $records = null;

    public function __construct(public readonly Media $media)
    {
    }

    public function front(): MediaFile|null
    {
        return $this->files()->first(fn (MediaFile $file): bool => $file->filename() !== $this->backName() && !in_array($file->filename(), $this->values(self::VERSION), true));
    }

    public function back(): MediaFile|null
    {
        return $this->files()->first(fn (MediaFile $file): bool => $file->filename() === $this->backName());
    }

    /**
     * The files to show: neither the back, nor the other versions.
     *
     * @return Collection<int,MediaFile>
     */
    public function shown(): Collection
    {
        return $this->media->mediaFiles()
            ->filter(fn (MediaFile $file): bool => $file->filename() !== $this->backName() && !in_array($file->filename(), $this->values(self::VERSION), true));
    }

    /**
     * Other versions of the same photo, kept but not shown.
     *
     * @return Collection<int,MediaFile>
     */
    public function versions(): Collection
    {
        return $this->files()->filter(fn (MediaFile $file): bool => in_array($file->filename(), $this->values(self::VERSION), true))->values();
    }

    /**
     * All the values of a tag that may be repeated.
     *
     * @return array<int,string>
     */
    public function values(string $tag): array
    {
        return $this->media->facts([$tag], false, null, true)->map(static fn (Fact $fact): string => $fact->value())->values()->all();
    }

    /**
     * The text written on the back of the photo.
     */
    public function transcript(): string
    {
        $fact = $this->fact(self::BACK);

        if ($fact === null || preg_match('/\n2 NOTE ?(.*(?:\n3 CONT ?.*)*)/', $fact->gedcom(), $match) !== 1) {
            return '';
        }

        return (string) preg_replace('/\n3 CONT ?/', "\n", $match[1]);
    }

    /**
     * The title, or an empty text when nobody has given one.
     */
    public function title(): string
    {
        return $this->front()?->title() ?? '';
    }

    /**
     * The title or, when nobody has given one, a short description: event, people, family, place, or name of the file.
     *
     * @param array{people:Collection<int,Individual>,events:Collection<int,Fact>,families:Collection<int,Family>}|null $links Known links, to spare a search
     */
    public function label(array|null $links = null): string
    {
        if ($this->title() !== '') {
            return $this->title();
        }

        $links ??= ['people' => $this->people()->pluck('person'), 'events' => $this->events(), 'families' => $this->families()];
        $event = $links['events']->first();

        if ($event instanceof Fact) {
            $record = $event->record();
            $others = $record instanceof Family ? $record->spouses() : new Collection([$record]);

            return self::plain($event->label()) . ' · ' . self::names($others);
        }

        if ($links['people']->isNotEmpty()) {
            return self::names($links['people']);
        }

        $family = $links['families']->first();

        if ($family instanceof Family) {
            return I18N::translate('Family of %s', self::names($family->spouses()));
        }

        if ($this->place()->gedcomName() !== '') {
            return self::plain($this->place()->shortName());
        }

        // Cameras, phones and webtrees give names that mean nothing: "IMG_4048", or a long code.
        $file = pathinfo((string) $this->front()?->filename(), PATHINFO_FILENAME);
        $code = preg_match('/^(img|image|dsc[nf]?|pxl|scan|photo|picture|mvi|received|fb|whatsapp|screenshot|capture|p)?(?:[a-f\d]{16,}|[\W_\d]|img|image|at|am|pm|wa)*+$/i', $file) === 1;

        return $code ? I18N::translate('Photo to describe') : (string) preg_replace('/[_-]+/', ' ', $file);
    }

    /**
     * @param Collection<int,Individual> $people
     */
    private static function names(Collection $people): string
    {
        $people = $people->filter(static fn (Individual $person): bool => $person->canShowName())->values();
        $full   = $people->map(static fn (Individual $person): string => self::plain($person->fullName()));

        if ($people->count() <= 1) {
            return (string) $full->first();
        }

        if ($people->count() === 2) {
            return I18N::translate('%1$s and %2$s', $full[0], $full[1]);
        }

        $first = $people->map(static function (Individual $person, int $index) use ($full): string {
            $given = (string) ($person->getAllNames()[$person->getPrimaryName()]['givn'] ?? '');

            return $given === '' || $given === Individual::PRAENOMEN_NESCIO ? $full[$index] : explode(' ', str_replace('*', '', $given))[0];
        });

        if ($people->count() <= 4) {
            return I18N::translate('%1$s and %2$s', $first->slice(0, -1)->implode(', '), $first->last());
        }

        return I18N::translate('%1$s and %2$s others', $first->take(3)->implode(', '), I18N::number($people->count() - 3));
    }

    private static function plain(string $html): string
    {
        return trim(html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5));
    }

    public function gedcomDate(): string
    {
        return $this->fact(self::DATE)?->value() ?? '';
    }

    public function date(): Date
    {
        return new Date($this->gedcomDate());
    }

    public function place(): Place
    {
        return new Place($this->fact(self::PLACE)?->value() ?? '', $this->media->tree());
    }

    /**
     * Faces that nobody has recognised yet.
     *
     * @return array<string,array<int,float>> Frames, by fact identifier
     */
    public function unknownFaces(): array
    {
        $faces = [];

        foreach ($this->media->facts([self::FACE], false, null, true) as $fact) {
            $box = self::box($fact->value());

            if ($box !== null) {
                $faces[$fact->id()] = $box;
            }
        }

        return $faces;
    }

    /**
     * @return Collection<int,array{person:Individual,box:array<int,float>|null}>
     */
    public function people(): Collection
    {
        return $this->records()
            ->filter(static fn ($record): bool => $record instanceof Individual)
            ->map(function (Individual $person): array|null {
                $fact = self::link($person, $this->media);

                return $fact === null ? null : ['person' => $person, 'box' => self::boxOf($fact)];
            })
            ->filter()
            ->values();
    }

    /**
     * Events that this photo illustrates.
     *
     * @return Collection<int,Fact>
     */
    public function events(): Collection
    {
        return $this->records()
            ->flatMap(static fn (Individual|Family $record): Collection => $record->facts([], false, null, true))
            ->filter(fn (Fact $fact): bool => str_contains($fact->gedcom() . "\n", "\n2 OBJE @" . $this->media->xref() . "@\n"))
            ->values();
    }

    /**
     * Families that use this photo, without a particular event.
     *
     * @return Collection<int,Family>
     */
    public function families(): Collection
    {
        return $this->records()
            ->filter(fn ($record): bool => $record instanceof Family && $record->facts(['OBJE'], false, null, true)
                ->contains(fn (Fact $fact): bool => $fact->value() === '@' . $this->media->xref() . '@'))
            ->values();
    }

    /**
     * The link from a person to a photo.
     */
    public static function link(Individual $person, Media $media): Fact|null
    {
        return $person->facts(['OBJE'], false, null, true)
            ->first(static fn (Fact $fact): bool => $fact->value() === '@' . $media->xref() . '@');
    }

    /**
     * @return array<int,float>|null
     */
    public static function boxOf(Fact $fact): array|null
    {
        return preg_match('/\n2 ' . self::FACE . ' (.+)/', $fact->gedcom(), $match) === 1 ? self::box($match[1]) : null;
    }

    /**
     * Reads a frame, and refuses anything that is not inside the image.
     *
     * @return array<int,float>|null
     */
    public static function box(string $text): array|null
    {
        if (preg_match('/^\d{1,3}(\.\d+)?( \d{1,3}(\.\d+)?){3}$/', $text) !== 1) {
            return null;
        }

        $box = array_map(floatval(...), explode(' ', $text));

        return $box[2] >= 0.5 && $box[3] >= 0.5 && $box[0] + $box[2] <= 100.1 && $box[1] + $box[3] <= 100.1 ? $box : null;
    }

    /**
     * Where to look when the image has to be cut: the face of this person, or everybody who is framed.
     *
     * @return string Position for the "object-position" property of CSS
     */
    public function focus(Individual $person): string
    {
        $link  = self::link($person, $this->media);
        $own   = $link === null ? null : self::boxOf($link);
        $boxes = $own !== null ? [$own] : [...$this->people()->pluck('box')->filter()->all(), ...array_values($this->unknownFaces())];

        if ($boxes === []) {
            // Heads are rarely at the bottom.
            return '50% 25%';
        }

        $x = array_sum(array_map(static fn (array $box): float => $box[0] + $box[2] / 2, $boxes)) / count($boxes);
        $y = array_sum(array_map(static fn (array $box): float => $box[1] + $box[3] / 2, $boxes)) / count($boxes);

        return sprintf('%.1F%% %.1F%%', $x, $y);
    }

    /**
     * The part of the image to show in a portrait: the face with some space around it.
     *
     * @param array<int,float> $box
     *
     * @return array{x:float,y:float,width:float,height:float} Center and size, in percent of the image
     */
    public static function crop(array $box): array
    {
        [$left, $top, $width, $height] = $box;

        $scale  = min(1.8, 100 / max($width, $height));
        $width  = $width * $scale;
        $height = $height * $scale;

        return [
            'x'      => max($width / 2, min(100 - $width / 2, $left + $box[2] / 2)),
            'y'      => max($height / 2, min(100 - $height / 2, $top + $box[3] / 2)),
            'width'  => $width,
            'height' => $height,
        ];
    }

    /**
     * @param array<int,float> $box
     */
    public static function boxToGedcom(array $box): string
    {
        return sprintf('%.2F %.2F %.2F %.2F', ...$box);
    }

    public function fact(string $tag): Fact|null
    {
        return $this->media->facts([$tag], false, null, true)->first();
    }

    /**
     * @return Collection<int,MediaFile>
     */
    private function files(): Collection
    {
        return $this->media->mediaFiles()
            ->filter(static fn (MediaFile $file): bool => $file->isImage() && !$file->isPendingDeletion());
    }

    private function backName(): string
    {
        return $this->fact(self::BACK)?->value() ?? '';
    }

    /**
     * Visible people and families that use this photo, including changes that wait for approval.
     *
     * @return Collection<int,Individual|Family>
     */
    private function records(): Collection
    {
        return $this->records ??= (new LinkedRecordService())->allLinkedRecords($this->media)
            ->filter(static fn ($record): bool => ($record instanceof Individual || $record instanceof Family) && $record->canShow() && !$record->isPendingDeletion())
            ->unique(static fn (Individual|Family $record): string => $record->xref())
            ->values();
    }
}
