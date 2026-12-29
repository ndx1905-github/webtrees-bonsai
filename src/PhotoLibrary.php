<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Gedcom;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Tree;
use Illuminate\Support\Collection;

use function array_search;
use function count;
use function preg_match_all;
use function strlen;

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
     * How many people are named on each photo.
     *
     * @return array<string,int>
     */
    public function peopleCounts(): array
    {
        $links = [];

        $rows = DB::table('link')
            ->join('individuals', static function ($join): void {
                $join->on('i_file', '=', 'l_file')->on('i_id', '=', 'l_from');
            })
            ->where('l_file', '=', $this->tree->id())
            ->where('l_type', '=', 'OBJE')
            ->get(['l_from', 'l_to', 'i_gedcom']);

        foreach ($rows as $row) {
            $links[$row->l_from] ??= $row->i_gedcom;
        }

        // Changes that wait for approval replace the record.
        $changes = DB::table('change')
            ->where('gedcom_id', '=', $this->tree->id())
            ->where('status', '=', 'pending')
            ->orderBy('change_id')
            ->get(['xref', 'new_gedcom']);

        foreach ($changes as $change) {
            $links[$change->xref] = $change->new_gedcom;
        }

        $counts = [];

        foreach ($links as $gedcom) {
            if (preg_match_all('/\n1 OBJE @(' . Gedcom::REGEX_XREF . ')@/', $gedcom, $matches) > 0) {
                foreach ($matches[1] as $xref) {
                    $counts[$xref] = ($counts[$xref] ?? 0) + 1;
                }
            }
        }

        return $counts;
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
     * @return array<int,string>
     */
    private function xrefs(): array
    {
        return DB::table('media')
            ->where('m_file', '=', $this->tree->id())
            ->pluck('m_id')
            ->sort(static fn (string $x, string $y): int => [strlen($y), $y] <=> [strlen($x), $x])
            ->values()
            ->all();
    }
}
