<?php

declare(strict_types=1);

namespace Bonsai;

use Bonsai\Http\PhotoPage;
use Fisharebest\Webtrees\Date;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Tree;

use function html_entity_decode;

use const ENT_HTML5;
use const ENT_QUOTES;

/**
 * Lives, events and photos in time, as plain data for the browser. Everything is filtered by the access rules of
 * webtrees.
 */
final class TimelinePresenter
{
    public function __construct(private readonly Tree $tree)
    {
    }

    /**
     * @return array<string,mixed>
     */
    public function data(): array
    {
        $people = [];
        $events = [];

        foreach (People::visible($this->tree) as $index => $person) {
            $presenter = new PersonPresenter($person);
            $people[]  = People::describe($person) + [
                'surname'  => TreePresenter::surname($person->getAllNames()[$person->getPrimaryName()] ?? []),
                'dead'     => $person->isDead(),
                'partners' => $presenter->unions()->pluck('partner')->filter()->map(static fn (Individual $partner): string => $partner->xref())->values()->all(),
            ];

            foreach ($presenter->events() as $fact) {
                if ($fact->date()->isOK()) {
                    $events[] = ['person' => $index] + $this->event($fact);
                }
            }
        }

        return ['people' => $people, 'events' => $events, 'photos' => $this->photos()];
    }

    /**
     * @return array<string,mixed>
     */
    private function event(Fact $fact): array
    {
        $value = $fact->value() === 'Y' ? '' : $fact->value();

        return [
            'fact'  => $fact->id(),
            'kind'  => People::kind($fact),
            'icon'  => People::icon($fact),
            'label' => People::plain($fact->label()) . ($value === '' ? '' : ' · ' . $value),
            'place' => $fact->place()->gedcomName(),
        ] + self::when($fact->date());
    }

    /**
     * @return array<int,array<string,mixed>>
     */
    private function photos(): array
    {
        $library = new PhotoLibrary($this->tree);
        $links   = $library->links();
        $photos  = [];

        foreach ($library->photos() as $photo) {
            if ($photo->date()->isOK()) {
                $link     = $links[$photo->media->xref()] ?? null;
                $photos[] = [
                    'label'  => $link === null ? $photo->label() : $photo->label($link),
                    'people' => $photo->people()->pluck('person')->map(static fn (Individual $person): string => $person->xref())->values()->all(),
                    'url'    => PhotoPage::url($photo->media),
                    'thumb'  => html_entity_decode($photo->front()->imageUrl(480, 480, 'contain'), ENT_QUOTES | ENT_HTML5),
                ] + self::when($photo->date());
            }
        }

        return $photos;
    }

    /**
     * @return array{date:string,from:int,to:int} The date as text, and its first and last days (Julian day numbers)
     */
    public static function when(Date $date): array
    {
        return ['date' => People::plain($date->display()), 'from' => $date->minimumJulianDay(), 'to' => $date->maximumJulianDay()];
    }
}
