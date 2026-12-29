<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\MediaFile;
use Fisharebest\Webtrees\Note;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Source;
use Illuminate\Support\Collection;

use function array_map;
use function in_array;
use function max;
use function preg_match;
use function preg_match_all;
use function trim;

use const PREG_SET_ORDER;

/**
 * Prepares one person for display.
 *
 * Records and facts are only read through the webtrees methods that apply the privacy rules.
 * Never read the raw GEDCOM of a whole record here: it would bypass them.
 */
final class PersonPresenter
{
    private const array PERSONAL_FACTS = [
        'INDI:BIRT', 'INDI:CHR', 'INDI:BAPM', 'INDI:ADOP', 'INDI:BARM', 'INDI:BASM', 'INDI:CONF', 'INDI:FCOM',
        'INDI:EDUC', 'INDI:GRAD', 'INDI:OCCU', 'INDI:RESI', 'INDI:PROP', 'INDI:CENS', 'INDI:EMIG', 'INDI:IMMI',
        'INDI:NATU', 'INDI:ORDN', 'INDI:RETI', 'INDI:WILL', 'INDI:PROB', 'INDI:EVEN', 'INDI:FACT', 'INDI:_MILI',
        'INDI:_MILT', 'INDI:DEAT', 'INDI:BURI', 'INDI:CREM',
    ];

    private const array FAMILY_FACTS = [
        'FAM:ENGA', 'FAM:MARR', 'FAM:MARC', 'FAM:DIV', 'FAM:ANUL', 'FAM:RESI', 'FAM:EVEN',
    ];

    /** @var Collection<int,Fact>|null */
    private Collection|null $events = null;

    public function __construct(public readonly Individual $person)
    {
    }

    public function portrait(): MediaFile|null
    {
        return $this->person->findHighlightedMediaFile();
    }

    /**
     * Where the face is on the portrait, when somebody has framed it.
     *
     * @return array{x:float,y:float,width:float,height:float}|null
     */
    public function portraitCrop(): array|null
    {
        $portrait = $this->portrait();
        $link     = $portrait === null ? null : Photo::link($this->person, $portrait->media());
        $box      = $link === null ? null : Photo::boxOf($link);

        return $box === null ? null : Photo::crop($box);
    }

    /**
     * Address of an image that contains the portrait, large enough for a face of this size.
     */
    public function portraitUrl(int $width, int $height): string
    {
        $crop = $this->portraitCrop();

        if ($crop === null) {
            return $this->portrait()?->imageUrl($width, $height, 'crop') ?? '';
        }

        // Few sizes, because webtrees keeps a copy of each one.
        $needed = max($width * 100 / $crop['width'], $height * 100 / $crop['height']);
        $size   = $needed <= 480 ? 480 : ($needed <= 960 ? 960 : 1600);

        return (string) $this->portrait()?->imageUrl($size, $size, 'contain');
    }

    /**
     * Years of birth and death, or nothing when both are unknown.
     */
    public function lifespan(): string
    {
        return $this->person->getBirthDate()->isOK() || $this->person->getDeathDate()->isOK() ? $this->person->lifespan() : '';
    }

    public function occupation(): string
    {
        $fact = $this->person->facts(['OCCU'], true, null, true)->last();

        return $fact instanceof Fact ? $fact->value() : '';
    }

    /**
     * Marriages and other unions, the first one first.
     *
     * @return Collection<int,array{union:Union,partner:Individual|null}>
     */
    public function unions(): Collection
    {
        $previous = 0;

        return $this->person->spouseFamilies()
            ->filter(static fn (Family $family): bool => $family->canShow())
            ->map(function (Family $family): array {
                $first = $family->children()
                    ->filter(static fn (Individual $child): bool => $child->getBirthDate()->isOK() && ChildLink::of($child, $family) === ChildLink::Birth)
                    ->map(static fn (Individual $child): int => $child->getBirthDate()->gregorianYear())
                    ->min();

                return ['union' => new Union($family), 'partner' => $family->spouse($this->person), 'first' => $first ?? 0];
            })
            // Without any date, a union keeps its place after the one that webtrees gives before it.
            ->map(static function (array $item) use (&$previous): array {
                $previous = $item['union']->start() ?: ($item['first'] ?: $previous);

                return ['order' => $previous] + $item;
            })
            ->sortBy('order')
            ->values();
    }

    /**
     * @return array<int,array{label:string,people:Collection<int,Individual>}>
     */
    public function relatives(): array
    {
        $birth    = new Collection();
        $groups   = ['adoptive' => $birth, 'foster' => $birth, 'parents' => $birth, 'siblings' => $birth, 'steps' => $birth];
        $children = [ChildLink::Birth->value => $birth, ChildLink::Adopted->value => $birth, ChildLink::Foster->value => $birth];

        foreach ($this->person->childFamilies() as $family) {
            $link  = ChildLink::of($this->person, $family);
            $group = match ($link) {
                ChildLink::Adopted => 'adoptive',
                ChildLink::Foster  => 'foster',
                default            => 'parents',
            };

            $groups[$group] = $groups[$group]->concat($family->spouses());

            // Children who only live in the same foster family are not brothers and sisters.
            if ($link !== ChildLink::Foster) {
                $groups['siblings'] = $groups['siblings']->concat($family->children()->filter(static fn (Individual $child): bool => ChildLink::of($child, $family) !== ChildLink::Foster));
            }
        }

        foreach ($this->person->spouseFamilies() as $family) {
            foreach ($family->children() as $child) {
                $link            = ChildLink::of($child, $family)->value;
                $children[$link] = $children[$link]->concat([$child]);
            }

            foreach ($family->spouse($this->person)?->spouseFamilies() ?? [] as $other) {
                if ($other->xref() !== $family->xref() && !$other->spouses()->contains(fn (Individual $spouse): bool => $spouse->xref() === $this->person->xref())) {
                    $groups['steps'] = $groups['steps']->concat($other->children());
                }
            }
        }

        $groups = [
            ['label' => I18N::translate('Parents'), 'people' => $groups['parents']],
            ['label' => I18N::translate('Adoptive parents'), 'people' => $groups['adoptive']],
            ['label' => I18N::translate('Foster family'), 'people' => $groups['foster']],
            ['label' => I18N::translate('Siblings'), 'people' => $groups['siblings']],
            ['label' => I18N::translate('Children'), 'people' => $children[ChildLink::Birth->value]],
            ['label' => I18N::translate('Adopted children'), 'people' => $children[ChildLink::Adopted->value]],
            ['label' => I18N::translate('Fostered children'), 'people' => $children[ChildLink::Foster->value]],
            ['label' => I18N::translate('Children of the partner'), 'people' => $groups['steps']],
        ];

        $groups = array_map(fn (array $group): array => [
            'label'  => $group['label'],
            'people' => $group['people']
                ->filter()
                ->reject(fn (Individual $relative): bool => $relative->xref() === $this->person->xref())
                ->unique(static fn (Individual $relative): string => $relative->xref())
                ->values(),
        ], $groups);

        return array_values(array_filter($groups, static fn (array $group): bool => $group['people']->isNotEmpty()));
    }

    /**
     * Personal and family events, in chronological order.
     *
     * @return Collection<int,Fact>
     */
    public function events(): Collection
    {
        if ($this->events === null) {
            $facts = $this->person->facts([], false, null, true)
                ->filter(static fn (Fact $fact): bool => in_array($fact->tag(), self::PERSONAL_FACTS, true));

            foreach ($this->person->spouseFamilies() as $family) {
                $facts = $facts->concat(
                    $family->facts([], false, null, true)
                        ->filter(static fn (Fact $fact): bool => in_array($fact->tag(), self::FAMILY_FACTS, true))
                );
            }

            $this->events = Fact::sortFacts($facts)->values();
        }

        return $this->events;
    }

    /**
     * The other person of a family event, such as the partner in a marriage.
     */
    public function partner(Fact $fact): Individual|null
    {
        $family = $fact->record();

        return $family instanceof Family ? $family->spouse($this->person) : null;
    }

    /**
     * @return array<string,array{name:string,years:array<int,string>}>
     */
    public function places(): array
    {
        $places = [];

        foreach ($this->events() as $fact) {
            $key = $fact->place()->gedcomName();

            if ($key === '') {
                continue;
            }

            $places[$key] ??= ['name' => $fact->place()->shortName(), 'years' => []];

            if ($fact->date()->isOK()) {
                $first  = $fact->date()->minimumDate()->year();
                $last   = $fact->date()->maximumDate()->year();
                $period = $first === $last ? (string) $first : $first . '–' . $last;

                if (!in_array($period, $places[$key]['years'], true)) {
                    $places[$key]['years'][] = $period;
                }
            }
        }

        return $places;
    }

    /**
     * Notes attached to the person.
     *
     * @return Collection<int,array{fact:Fact,text:string,html:string,pending:bool}>
     */
    public function stories(): Collection
    {
        return $this->person->facts(['NOTE'], false, null, true)
            ->map(function (Fact $fact): array {
                $note = $fact->target();

                if ($note instanceof Note) {
                    $text = $note->canShow() ? $note->getNote() : '';
                } else {
                    // An unresolved link is not a story.
                    $text = PersonEditor::isOwnNote($fact) ? $fact->value() : '';
                }

                return [
                    'fact'    => $fact,
                    'text'    => $text,
                    'html'    => Registry::markdownFactory()->autolink($text, $this->person->tree()),
                    'pending' => $fact->isPendingAddition(),
                ];
            })
            ->filter(static fn (array $story): bool => trim($story['text']) !== '')
            ->values();
    }

    /**
     * Photos of the person and of the events of their life, without duplicates.
     *
     * @return Collection<int,MediaFile>
     */
    public function photos(): Collection
    {
        $media = $this->person->facts(['OBJE'], false, null, true)
            ->map(static fn (Fact $fact) => $fact->target());

        foreach ($this->events() as $fact) {
            preg_match_all('/\n2 OBJE @([^@]+)@/', $fact->gedcom(), $matches);

            foreach ($matches[1] as $xref) {
                $media->push(Registry::mediaFactory()->make($xref, $this->person->tree()));
            }
        }

        return $media
            ->filter(static fn ($record): bool => $record instanceof Media && $record->canShow())
            ->unique(static fn (Media $record): string => $record->xref())
            ->flatMap(static fn (Media $record): Collection => (new Photo($record))->shown())
            ->filter(static fn (MediaFile $file): bool => $file->isImage() && !$file->isPendingDeletion() && ($file->isExternal() || $file->fileExists()))
            ->values();
    }

    /**
     * @return array{reliability:Reliability,sources:array<int,Source>}
     */
    public function evidence(Fact $fact): array
    {
        $sources   = [];
        $qualities = [];

        preg_match_all('/\n2 SOUR @([^@]+)@((?:\n[3-9] .*)*)/', $fact->gedcom(), $matches, PREG_SET_ORDER);

        foreach ($matches as $match) {
            $source = Registry::sourceFactory()->make($match[1], $this->person->tree());

            if ($source instanceof Source && $source->canShow()) {
                $sources[]   = $source;
                $qualities[] = preg_match('/\n3 QUAY ([0-3])/', $match[2], $quality) === 1 ? (int) $quality[1] : null;
            }
        }

        return ['reliability' => Reliability::fromQualities($qualities), 'sources' => $sources];
    }
}
