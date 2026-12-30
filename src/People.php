<?php

declare(strict_types=1);

namespace Bonsai;

use Bonsai\Http\PersonPage;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Tree;
use Illuminate\Support\Collection;

use function explode;
use function html_entity_decode;
use function strip_tags;
use function trim;

use const ENT_HTML5;
use const ENT_QUOTES;

/**
 * The people of a tree that the current user may see, as plain data for the browser.
 */
final class People
{
    private const array KINDS = [
        'BIRT' => 'birth', 'BAPM' => 'birth', 'CHR' => 'birth', 'ADOP' => 'birth',
        'MARR' => 'marriage', 'MARB' => 'marriage', 'ENGA' => 'marriage', 'DIV' => 'marriage',
        'RESI' => 'home', 'CENS' => 'home', 'EMIG' => 'home', 'IMMI' => 'home', 'NATU' => 'home',
        'DEAT' => 'death', 'BURI' => 'death', 'CREM' => 'death',
    ];

    /** What the icon of the timeline shows. */
    private const array ICONS = [
        'BIRT' => 'birth', 'BAPM' => 'birth', 'CHR' => 'birth', 'ADOP' => 'birth',
        'MARR' => 'marriage', 'MARB' => 'marriage', 'ENGA' => 'marriage', 'DIV' => 'divorce', 'DIVF' => 'divorce', 'ANUL' => 'divorce',
        'RESI' => 'home', 'CENS' => 'home', 'PROP' => 'home', 'EMIG' => 'travel', 'IMMI' => 'travel', 'NATU' => 'travel',
        'EDUC' => 'school', 'GRAD' => 'school', 'OCCU' => 'work', 'RETI' => 'work', '_MILT' => 'military', '_MILI' => 'military',
        'DEAT' => 'death', 'BURI' => 'death', 'CREM' => 'death',
    ];

    /**
     * @return Collection<int,Individual>
     */
    public static function visible(Tree $tree): Collection
    {
        return DB::table('individuals')
            ->where('i_file', '=', $tree->id())
            ->orderBy('i_id')
            ->select(['individuals.*'])
            ->get()
            ->map(Registry::individualFactory()->mapper($tree))
            ->filter(static fn (Individual $person): bool => $person->canShow())
            ->values();
    }

    /**
     * @return array<string,mixed>
     */
    public static function describe(Individual $person): array
    {
        $parents = [];

        foreach ($person->childFamilies() as $family) {
            if (ChildLink::of($person, $family) !== ChildLink::Foster) {
                foreach ($family->spouses() as $parent) {
                    $parents[] = $parent->xref();
                }
            }
        }

        return [
            'id'      => $person->xref(),
            'name'    => self::plain($person->fullName()),
            'life'    => self::plain((new PersonPresenter($person))->lifespan()),
            'birth'   => $person->getBirthDate()->isOK() ? $person->getBirthDate()->gregorianYear() : 0,
            'death'   => $person->getDeathDate()->isOK() ? $person->getDeathDate()->gregorianYear() : 0,
            'url'     => PersonPage::url($person),
            'parents' => $parents,
        ];
    }

    public static function kind(Fact $fact): string
    {
        return self::KINDS[explode(':', $fact->tag())[1] ?? ''] ?? 'other';
    }

    public static function icon(Fact $fact): string
    {
        return self::ICONS[explode(':', $fact->tag())[1] ?? ''] ?? 'other';
    }

    /** Text without HTML. */
    public static function plain(string $html): string
    {
        return trim(html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5));
    }
}
