<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\PhotoLibrary;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Module\ModuleMapAutocompleteInterface;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Place;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Services\SearchService;
use Fisharebest\Webtrees\Validator;
use Illuminate\Support\Collection;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function explode;
use function levenshtein;
use function mb_strtolower;
use function response;
use function str_contains;
use function strlen;
use function strtr;
use function trim;

/**
 * Places already used in webtrees or on a photo. Also tells whether a place is new, and which known one looks like it.
 */
final class PlaceSuggestions implements RequestHandlerInterface
{
    private const int LIMIT = 20;

    // Enough to compare: accents are the most frequent difference between two spellings.
    private const array ACCENTS = [
        'à' => 'a', 'á' => 'a', 'â' => 'a', 'ã' => 'a', 'ä' => 'a', 'å' => 'a', 'ç' => 'c', 'è' => 'e', 'é' => 'e', 'ê' => 'e', 'ë' => 'e',
        'ì' => 'i', 'í' => 'i', 'î' => 'i', 'ï' => 'i', 'ñ' => 'n', 'ò' => 'o', 'ó' => 'o', 'ô' => 'o', 'õ' => 'o', 'ö' => 'o', 'ø' => 'o',
        'ù' => 'u', 'ú' => 'u', 'û' => 'u', 'ü' => 'u', 'ý' => 'y', 'ÿ' => 'y', 'œ' => 'oe', 'æ' => 'ae', '-' => ' ', '’' => "'",
    ];

    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree  = Validator::attributes($request)->tree();
        $query = trim(Validator::queryParams($request)->string('query', ''));
        $check = Validator::queryParams($request)->boolean('check', false);

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, Validator::attributes($request)->user());

        $search = Registry::container()->get(SearchService::class);
        $photos = (new PhotoLibrary($tree))->places();
        $names  = static fn (Collection $places): Collection => $places->map(static fn (Place $place): string => $place->gedcomName());

        if ($check) {
            // The same writing as the one that will be saved.
            $query = (new Place($query, $tree))->gedcomName();
            $known = $names($search->searchPlaces($tree, ''))->concat($photos)->unique();

            return response(['known' => $known->contains($query), 'close' => $known->contains($query) ? '' : self::closest($query, $known)]);
        }

        $plain  = self::plain($query);
        $places = $photos
            ->filter(static fn (string $place): bool => str_contains(self::plain($place), $plain))
            ->concat($names($search->searchPlaces($tree, $query, 0, self::LIMIT)))
            ->unique()
            ->take(self::LIMIT);

        // Nothing here: asks the gazetteers that webtrees uses, if there are any.
        foreach (Registry::container()->get(ModuleService::class)->findByInterface(ModuleMapAutocompleteInterface::class) as $module) {
            if ($places->isEmpty()) {
                $places = (new Collection($module->searchPlaceNames($query)))->sort();
            }
        }

        return response($places->values()->map(static fn (string $place): array => ['value' => $place])->all());
    }

    /**
     * The known place that differs by one or two letters, or by its accents, or that is the same place with more details.
     *
     * @param Collection<int,string> $known
     */
    private static function closest(string $query, Collection $known): string
    {
        $plain = self::plain($query);
        $best  = '';
        $least = 3;

        if ($plain === '') {
            return '';
        }

        foreach ($known as $place) {
            $other = self::plain($place);

            foreach ([$other, explode(', ', $other)[0]] as $details => $text) {
                // A short name has many neighbors: "Rome" is not "Rouen".
                $allowed  = strlen($plain) < 5 ? 0 : (strlen($plain) < 8 ? 1 : 2);
                $distance = strlen($plain) > 200 || strlen($text) > 200 ? 9 : levenshtein($plain, $text);

                if ($distance <= $allowed && $distance + $details / 2 < $least) {
                    $best  = $place;
                    $least = $distance + $details / 2;
                }
            }
        }

        return $best;
    }

    private static function plain(string $text): string
    {
        return strtr(mb_strtolower($text), self::ACCENTS);
    }
}
