<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Tree;

use function array_key_exists;
use function count;

/**
 * The journeys of the people who served in a war, as plain data for the browser.
 *
 * A step is a "military service" fact of webtrees (_MILT). Its text says what happened; TYPE says what kind of step it
 * is, AGNC names the unit, and the extra tag _CERT says how sure the step is.
 */
final class WarPresenter
{
    public const string TAG = '_MILT';

    /** @var array<string,int> Position of each place in the list */
    private array $positions = [];

    /** @var array<int,array<string,mixed>> */
    private array $places = [];

    private readonly MapPresenter $map;

    public function __construct(private readonly Tree $tree)
    {
        $this->map = new MapPresenter($tree);
    }

    /**
     * @return array<string,string>
     */
    public static function kinds(): array
    {
        return [
            'service'   => I18N::translate('Service'),
            'combat'    => I18N::translate('Fighting'),
            'captivity' => I18N::translate('Captivity'),
            'return'    => I18N::translate('Return'),
            'death'     => I18N::translate('Death'),
        ];
    }

    /**
     * @return array<string,string>
     */
    public static function certainties(): array
    {
        return [
            'proven'  => I18N::translate('Proven by a document'),
            'deduced' => I18N::translate('Deduced from the unit'),
            'unsure'  => I18N::translate('To be confirmed'),
        ];
    }

    /**
     * @param bool $everyone Whether to list everybody too, to choose somebody in a form
     *
     * @return array<string,mixed>
     */
    public function data(bool $everyone): array
    {
        $people = [];
        $all    = [];

        foreach (People::visible($this->tree) as $person) {
            $facts = $person->facts([self::TAG, '_MILI'], false, null, true);

            if ($everyone || $facts->isNotEmpty()) {
                $about = People::describe($person);
            }

            if ($everyone) {
                $all[] = ['id' => $about['id'], 'name' => $about['name'], 'life' => $about['life']];
            }

            if ($facts->isNotEmpty()) {
                $can_edit = $person->canEdit();
                $death    = $person->facts(['DEAT'], false, null, true)->first(static fn (Fact $fact): bool => $fact->date()->isOK());

                $people[] = $about + [
                    'steps' => $facts->map(fn (Fact $fact): array => $this->step($fact, $can_edit))->values()->all(),
                    'end'   => $death === null ? null : ['kind' => 'death', 'cert' => 'proven', 'title' => People::plain($death->label())] + $this->step($death, false),
                ];
            }
        }

        return ['people' => $people, 'everyone' => $all, 'places' => $this->places];
    }

    /**
     * @return array<string,mixed>
     */
    private function step(Fact $fact, bool $can_edit): array
    {
        $kind = $fact->attribute('TYPE');
        $cert = $fact->attribute('_CERT');

        return [
            'fact'     => $fact->id(),
            // Other programs write free text in TYPE.
            'kind'     => array_key_exists($kind, self::kinds()) ? $kind : 'service',
            'cert'     => array_key_exists($cert, self::certainties()) ? $cert : 'unsure',
            'title'    => $fact->value() === 'Y' ? '' : $fact->value(),
            'unit'     => $fact->attribute('AGNC'),
            'raw'      => $fact->attribute('DATE'),
            'place'    => $this->place($fact),
            'note'     => PersonEditor::note($fact),
            'editable' => $can_edit && $fact->canEdit(),
            'pending'  => $fact->isPendingAddition(),
        ] + ($fact->date()->isOK() ? TimelinePresenter::when($fact->date()) : ['date' => '', 'from' => 0, 'to' => 0]);
    }

    private function place(Fact $fact): int|null
    {
        $name = $fact->place()->gedcomName();

        if ($name === '') {
            return null;
        }

        if (!array_key_exists($name, $this->positions)) {
            $row = $this->map->location($name);

            $this->positions[$name] = count($this->places);
            $this->places[]         = [
                'name' => $name,
                'lat'  => $row?->latitude === null ? $fact->latitude() : (float) $row->latitude,
                'lng'  => $row?->longitude === null ? $fact->longitude() : (float) $row->longitude,
            ];
        }

        return $this->positions[$name];
    }
}
