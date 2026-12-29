<?php

declare(strict_types=1);

namespace Bonsai;

use Bonsai\Http\PersonPage;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Tree;

use function array_filter;
use function array_values;
use function count;
use function html_entity_decode;
use function preg_match;
use function str_replace;
use function strip_tags;
use function strtok;
use function trim;

use const ENT_HTML5;
use const ENT_QUOTES;

/**
 * The whole family tree, as compact data for the browser.
 *
 * Contains only what the current user may see: people whose name is private are left out,
 * and people whose details are private only have a name.
 */
final class TreePresenter
{
    /** @var array<string,int> Position in the list, by record identifier */
    private array $positions = [];

    public function __construct(private readonly Tree $tree)
    {
    }

    /**
     * @return array{people:array<int,array<string,mixed>>,families:array<int,array{partners:array<int,int>,children:array<int,int>}>}
     */
    public function data(): array
    {
        $people = [];

        $individuals = DB::table('individuals')
            ->where('i_file', '=', $this->tree->id())
            ->orderBy('i_id')
            ->select(['individuals.*'])
            ->get()
            ->map(Registry::individualFactory()->mapper($this->tree))
            ->filter(static fn (Individual $person): bool => $person->canShowName());

        foreach ($individuals as $person) {
            $this->positions[$person->xref()] = count($people);
            $people[] = $this->person($person);
        }

        $families = DB::table('families')
            ->where('f_file', '=', $this->tree->id())
            ->orderBy('f_id')
            ->select(['families.*'])
            ->get()
            ->map(Registry::familyFactory()->mapper($this->tree))
            ->filter(fn (Family $family): bool => $family->canShow() || $this->tree->getPreference('SHOW_PRIVATE_RELATIONSHIPS') === '1')
            ->map(fn (Family $family): array => [
                'id'       => $family->xref(),
                'partners' => $this->positionsOf($family->spouses()->all()),
                'children' => $this->positionsOf($family->children()->all()),
            ] + $this->childLinks($family) + self::union($family))
            ->filter(static fn (array $family): bool => count($family['partners']) + count($family['children']) > 1)
            ->values()
            ->all();

        return ['people' => $people, 'families' => $families];
    }

    /**
     * @param array<Individual> $people
     *
     * @return array<int,int>
     */
    private function positionsOf(array $people): array
    {
        $positions = [];

        foreach ($people as $person) {
            $position = $this->positions[$person->xref()] ?? null;

            if ($position !== null) {
                $positions[$position] = $position;
            }
        }

        return array_values($positions);
    }

    /**
     * Children who were adopted or fostered, by position.
     *
     * @return array{kinds?:object}
     */
    private function childLinks(Family $family): array
    {
        $kinds = [];

        foreach ($family->children() as $child) {
            $position = $this->positions[$child->xref()] ?? null;
            $link     = $child->canShow() ? ChildLink::of($child, $family) : ChildLink::Birth;

            if ($position !== null && $link !== ChildLink::Birth) {
                $kinds[$position] = $link->value;
            }
        }

        return $kinds === [] ? [] : ['kinds' => (object) $kinds];
    }

    /**
     * When the union began and how it ended, if we know.
     *
     * @return array<string,int|string|bool>
     */
    private static function union(Family $family): array
    {
        if (!$family->canShow()) {
            return [];
        }

        $union = new Union($family);

        return array_filter(['start' => $union->start(), 'end' => $union->end(), 'how' => $union->how(), 'married' => $union->married()]);
    }

    /**
     * The surname as it is displayed. The "surn" field, made for sorting, may keep an older spelling.
     *
     * @param array<string,string> $name
     */
    private static function surname(array $name): string
    {
        $surname = trim((string) ($name['surname'] ?? ''));

        return $surname === Individual::NOMEN_NESCIO ? '' : $surname;
    }

    /**
     * The name after the wedding: the one that webtrees knows, or the name of the last husband.
     */
    private static function marriedName(Individual $person): string
    {
        foreach ($person->getAllNames() as $name) {
            if ($name['type'] === '_MARNM' && self::surname($name) !== '') {
                return self::surname($name);
            }
        }

        if ($person->sex() !== 'F') {
            return '';
        }

        foreach ($person->spouseFamilies()->reverse() as $family) {
            $spouse = $family->spouse($person);

            // "_NMR": webtrees knows that they never married.
            if ($spouse === null || $spouse->sex() !== 'M' || !$spouse->canShowName() || $family->facts(['_NMR'])->isNotEmpty()) {
                continue;
            }

            $surname = self::surname($spouse->getAllNames()[$spouse->getPrimaryName()] ?? []);

            if ($surname !== '') {
                return $surname;
            }
        }

        return '';
    }

    /**
     * @return array<string,mixed>
     */
    private function person(Individual $person): array
    {
        $name  = self::plain($person->fullName());
        $names = $person->getAllNames()[$person->getPrimaryName()] ?? [];
        $given = str_replace('*', '', (string) ($names['givn'] ?? ''));
        $first = $given === '' || $given === Individual::PRAENOMEN_NESCIO ? '…' : (string) strtok($given, ' ');

        if (!$person->canShow()) {
            return ['id' => $person->xref(), 'name' => $name, 'first' => $first, 'private' => true];
        }

        $page     = new PersonPresenter($person);
        $portrait = $page->portrait();
        $photos   = $person->facts(['OBJE'], false, null, true)->count();
        $birth    = $person->getBirthDate();
        $death    = $person->getDeathDate();
        $sourced  = $person->facts(['SOUR'], false, null, true)->isNotEmpty()
            || $page->events()->contains(static fn ($fact): bool => preg_match('/\n2 SOUR /', $fact->gedcom()) === 1);

        return array_filter([
            'id'      => $person->xref(),
            'name'    => $name,
            'first'   => $first,
            'surname' => self::surname($names),
            'families' => $person->facts(['FAMS'], false, null, true)->count() < 2 ? [] : $person->facts(['FAMS'], false, null, true)->map(static fn (Fact $fact): string => trim($fact->value(), '@'))->values()->all(),
            'married' => self::marriedName($person),
            'sex'     => $person->sex(),
            'birth'   => $birth->isOK() ? $birth->gregorianYear() : 0,
            'death'   => $death->isOK() ? $death->gregorianYear() : 0,
            'life'    => self::plain($page->lifespan()),
            'photos'  => $photos,
            'story'   => $person->facts(['NOTE'], false, null, true)->isNotEmpty(),
            'image'   => $portrait === null ? '' : html_entity_decode($page->portraitUrl(216, 186), ENT_QUOTES | ENT_HTML5),
            'crop'    => array_values($page->portraitCrop() ?? []),
            'url'     => PersonPage::url($person),
            'missing' => array_values(array_filter([
                $birth->isOK() ? '' : 'date',
                $person->getBirthPlace()->gedcomName() === '' ? 'place' : '',
                $portrait === null ? 'photo' : '',
                $sourced ? '' : 'source',
                $person->isDead() && !$death->isOK() ? 'death' : '',
            ])),
        ]);
    }

    private static function plain(string $html): string
    {
        return trim(html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5));
    }
}
