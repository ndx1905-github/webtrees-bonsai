<?php

declare(strict_types=1);

namespace Bonsai;

use Bonsai\Http\PersonPage;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Individual;
use Illuminate\Support\Collection;

use function html_entity_decode;
use function in_array;
use function strip_tags;
use function trim;

use const ENT_HTML5;
use const ENT_QUOTES;

/**
 * What the page of a photo needs, as plain data for the browser.
 */
final class PhotoPresenter
{
    public function __construct(private readonly Photo $photo)
    {
    }

    /**
     * @return array<string,mixed>
     */
    public function data(): array
    {
        $faces = [];

        foreach ($this->photo->people() as ['person' => $person, 'box' => $box]) {
            $faces[] = ['id' => $person->xref(), 'name' => self::plain($person->fullName()), 'url' => PersonPage::url($person), 'box' => $box, 'portrait' => $person->findHighlightedMediaFile()?->media()->xref() === $this->photo->media->xref()];
        }

        foreach ($this->photo->unknownFaces() as $id => $box) {
            $faces[] = ['id' => $id, 'name' => '', 'url' => '', 'box' => $box, 'portrait' => false];
        }

        return [
            'label'      => $this->photo->label(),
            'faces'      => $faces,
            'events'     => $this->events(),
            'transcript' => $this->photo->transcript(),
        ];
    }

    /**
     * Events of the people on the photo, and those that the photo already illustrates.
     *
     * @return array<int,array{id:string,label:string,date:string,place:string,linked:bool}>
     */
    private function events(): array
    {
        $linked = $this->photo->events();
        $facts  = $linked;

        foreach ($this->photo->people() as ['person' => $person]) {
            $facts = $facts->concat((new PersonPresenter($person))->events());
        }

        $ids = $linked->map(static fn (Fact $fact): string => self::key($fact))->all();

        return Fact::sortFacts($facts->unique(self::key(...)))
            ->map(static fn (Fact $fact): array => [
                'id'     => self::key($fact),
                'label'  => self::label($fact),
                'date'   => $fact->attribute('DATE'),
                'place'  => $fact->place()->gedcomName(),
                'linked' => in_array(self::key($fact), $ids, true),
            ])
            ->values()
            ->all();
    }

    private static function key(Fact $fact): string
    {
        return $fact->record()->xref() . ':' . $fact->id();
    }

    private static function label(Fact $fact): string
    {
        $record = $fact->record();
        $people = $record instanceof Family ? $record->spouses() : new Collection([$record]);
        $names  = $people->map(static fn (Individual $person): string => self::plain($person->fullName()))->implode(' & ');
        $date   = $fact->date()->isOK() ? ' (' . $fact->date()->gregorianYear() . ')' : '';

        return self::plain($fact->label()) . ' · ' . $names . $date;
    }

    private static function plain(string $html): string
    {
        return trim(html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5));
    }
}
