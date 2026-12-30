<?php

declare(strict_types=1);

namespace Bonsai;

use Bonsai\Http\PhotoPage;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Tree;

use function array_key_exists;
use function array_reverse;
use function count;
use function explode;
use function html_entity_decode;
use function mb_substr;

use const ENT_HTML5;
use const ENT_QUOTES;

/**
 * Who lived where and when, as plain data for the browser. Everything is filtered by the access rules of webtrees.
 */
final class MapPresenter
{
    /** @var array<string,int> Position of each place in the list */
    private array $positions = [];

    /** @var array<int,array<string,mixed>> */
    private array $places = [];

    /** @var array<string,object|null> Rows of the table of coordinates, by full name */
    private array $locations = [];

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
            $people[] = People::describe($person);

            foreach ((new PersonPresenter($person))->events() as $fact) {
                if ($fact->place()->gedcomName() !== '') {
                    $events[] = ['person' => $index] + $this->event($fact);
                }
            }
        }

        return ['people' => $people, 'events' => $events, 'photos' => $this->photos(), 'places' => $this->places];
    }

    /**
     * Coordinates that webtrees knows for a place, without creating anything.
     */
    public function location(string $name): object|null
    {
        if ($name === '') {
            return null;
        }

        if (!array_key_exists($name, $this->locations)) {
            $row = null;

            foreach (array_reverse(explode(', ', $name)) as $level => $part) {
                $row = DB::table('place_location')
                    ->where('place', '=', mb_substr($part, 0, 120))
                    ->when($level === 0, static fn ($query) => $query->whereNull('parent_id'), static fn ($query) => $query->where('parent_id', '=', $row->id))
                    ->first();

                if ($row === null) {
                    break;
                }
            }

            $this->locations[$name] = $row;
        }

        return $this->locations[$name];
    }

    /**
     * @return array<string,mixed>
     */
    private function event(Fact $fact): array
    {
        $date = $fact->date();

        return [
            'fact'  => $fact->id(),
            'kind'  => People::kind($fact),
            'label' => People::plain($fact->label()),
            'date'  => $date->isOK() ? People::plain($date->display()) : '',
            'year'  => $date->isOK() ? $date->minimumDate()->year() : 0,
            'end'   => $date->isOK() ? $date->maximumDate()->year() : 0,
            'day'   => $date->isOK() ? $date->minimumJulianDay() : 0,
            'place' => $this->place($fact->place()->gedcomName(), $fact->latitude(), $fact->longitude()),
        ];
    }

    /**
     * @return array<int,array<string,mixed>>
     */
    private function photos(): array
    {
        $photos = [];

        foreach ((new PhotoLibrary($this->tree))->photos() as $photo) {
            if ($photo->place()->gedcomName() !== '') {
                $photos[] = [
                    'place' => $this->place($photo->place()->gedcomName(), null, null),
                    'year'  => $photo->date()->isOK() ? $photo->date()->gregorianYear() : 0,
                    'label' => $photo->label(),
                    'url'   => PhotoPage::url($photo->media),
                    'thumb' => html_entity_decode($photo->front()->imageUrl(480, 480, 'contain'), ENT_QUOTES | ENT_HTML5),
                ];
            }
        }

        return $photos;
    }

    private function place(string $name, float|null $latitude, float|null $longitude): int
    {
        if (!array_key_exists($name, $this->positions)) {
            $row = $this->location($name);

            $this->positions[$name] = count($this->places);
            $this->places[]         = [
                'name' => $name,
                'lat'  => $row?->latitude === null ? null : (float) $row->latitude,
                'lng'  => $row?->longitude === null ? null : (float) $row->longitude,
            ];
        }

        $position = $this->positions[$name];

        // The coordinates written on an event are more precise than nothing.
        if ($this->places[$position]['lat'] === null && $latitude !== null && $longitude !== null) {
            $this->places[$position] = ['name' => $name, 'lat' => $latitude, 'lng' => $longitude];
        }

        return $position;
    }
}
