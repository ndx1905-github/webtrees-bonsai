<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Gedcom;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Tree;
use Illuminate\Support\Collection;

use function array_search;
use function count;
use function preg_match_all;
use function strlen;

use const PREG_SET_ORDER;

/**
 * All the photos of a tree that the current user may see, the newest first.
 */
final class PhotoLibrary
{
    public function __construct(private readonly Tree $tree)
    {
    }

    /**
     * @return Collection<int,Photo>
     */
    public function photos(): Collection
    {
        return (new Collection($this->xrefs()))
            ->map($this->photo(...))
            ->filter()
            ->values();
    }

    /**
     * The nearest visible photo before (-1) or after (1) this one.
     */
    public function neighbor(Media $media, int $direction): Photo|null
    {
        $xrefs = $this->xrefs();
        $index = array_search($media->xref(), $xrefs, true);

        for ($i = $index + $direction; $index !== false && $i >= 0 && $i < count($xrefs); $i += $direction) {
            $photo = $this->photo($xrefs[$i]);

            if ($photo !== null) {
                return $photo;
            }
        }

        return null;
    }

    /**
     * The people named on each photo, the events that it illustrates and its families, by media identifier.
     *
     * One pass over the records that use photos: much faster than one search for each photo.
     *
     * @return array<string,array{people:Collection<int,Individual>,events:Collection<int,Fact>,families:Collection<int,Family>}>
     */
    public function links(): array
    {
        $xrefs = DB::table('link')
            ->where('l_file', '=', $this->tree->id())
            ->where('l_type', '=', 'OBJE')
            ->pluck('l_from');

        // Records with changes that wait for approval.
        $changed = DB::table('change')
            ->where('gedcom_id', '=', $this->tree->id())
            ->where('status', '=', 'pending')
            ->pluck('xref');

        $links = [];

        foreach ($xrefs->concat($changed)->unique() as $xref) {
            $record = Registry::individualFactory()->make($xref, $this->tree) ?? Registry::familyFactory()->make($xref, $this->tree);

            if ($record === null || !$record->canShow() || $record->isPendingDeletion()) {
                continue;
            }

            foreach ($record->facts([], false, null, true) as $fact) {
                preg_match_all('/(?:^|\n)([12]) OBJE @(' . Gedcom::REGEX_XREF . ')@/', $fact->gedcom(), $matches, PREG_SET_ORDER);

                foreach ($matches as [, $level, $photo]) {
                    $links[$photo] ??= ['people' => new Collection(), 'events' => new Collection(), 'families' => new Collection()];

                    if ($level === '2') {
                        $links[$photo]['events']->push($fact);
                    } elseif ($record instanceof Individual) {
                        $links[$photo]['people']->push($record);
                    } else {
                        $links[$photo]['families']->push($record);
                    }
                }
            }
        }

        return $links;
    }

    /**
     * Places written on the visible photos.
     *
     * @return Collection<int,string>
     */
    public function places(): Collection
    {
        return (new Collection($this->xrefs(Photo::PLACE)))
            ->map($this->photo(...))
            ->filter()
            ->map(static fn (Photo $photo): string => $photo->place()->gedcomName())
            ->filter()
            ->unique()
            ->sort()
            ->values();
    }

    private function photo(string $xref): Photo|null
    {
        $media = Registry::mediaFactory()->make($xref, $this->tree);

        if ($media === null || !$media->canShow() || $media->isPendingDeletion()) {
            return null;
        }

        $photo = new Photo($media);

        return $photo->front() === null ? null : $photo;
    }

    /**
     * @param string $tag Only the records with this tag
     *
     * @return array<int,string>
     */
    private function xrefs(string $tag = ''): array
    {
        return DB::table('media')
            ->where('m_file', '=', $this->tree->id())
            ->when($tag !== '', static fn ($query) => $query->where('m_gedcom', DB::iLike(), '%1 ' . $tag . ' %'))
            ->pluck('m_id')
            ->sort(static fn (string $x, string $y): int => [strlen($y), $y] <=> [strlen($x), $x])
            ->values()
            ->all();
    }
}
