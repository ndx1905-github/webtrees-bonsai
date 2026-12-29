<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\DB;
use Fisharebest\Webtrees\Http\Exceptions\HttpAccessDeniedException;
use Fisharebest\Webtrees\Http\Exceptions\HttpBadRequestException;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\PlaceLocation;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function abs;
use function is_numeric;
use function preg_match;
use function response;
use function round;
use function str_replace;

/**
 * Gives coordinates to a place, or adds a place where somebody lived.
 */
final class MapAction implements RequestHandlerInterface
{
    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();
        $body = Validator::parsedBody($request);

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, $user);

        switch ($body->string('action')) {
            case 'locate':
                if (!Auth::isAdmin($user)) {
                    throw new HttpAccessDeniedException();
                }

                $this->locate($body->string('place'), $body->string('lat'), $body->string('lng'));
                break;

            case 'home':
                $this->addHome($tree, $body->string('person'), $body->string('start', ''), $body->string('end', ''), $body->string('place'), $body->string('note', ''));
                break;

            default:
                throw new HttpBadRequestException();
        }

        return response(['ok' => true]);
    }

    private function locate(string $place, string $latitude, string $longitude): void
    {
        $id = is_numeric($latitude) && is_numeric($longitude) && abs((float) $latitude) <= 90 && abs((float) $longitude) <= 180 ? (new PlaceLocation($place))->id() : null;

        if ($id === null) {
            throw new HttpBadRequestException();
        }

        // Five decimals, like webtrees: about one meter.
        DB::table('place_location')->where('id', '=', $id)->update([
            'latitude'  => round((float) $latitude, 5),
            'longitude' => round((float) $longitude, 5),
        ]);
    }

    private function addHome(Tree $tree, string $xref, string $start, string $end, string $place, string $note): void
    {
        $person = Auth::checkIndividualAccess(Registry::individualFactory()->make($xref, $tree), true);
        $place  = Registry::elementFactory()->make('INDI:RESI:PLAC')->canonical($place);
        $note   = Registry::elementFactory()->make('INDI:RESI:NOTE')->canonical($note);

        if ($place === '' || preg_match('/^(\d{3,4})?$/', $start) !== 1 || preg_match('/^(\d{3,4})?$/', $end) !== 1) {
            throw new HttpBadRequestException();
        }

        $date = match (true) {
            $start === $end => $start,
            $end === ''     => 'FROM ' . $start,
            $start === ''   => 'TO ' . $end,
            default         => 'FROM ' . $start . ' TO ' . $end,
        };

        $person->createFact(
            '1 RESI' . ($date === '' ? '' : "\n2 DATE " . $date) . "\n2 PLAC " . $place . ($note === '' ? '' : "\n2 NOTE " . str_replace("\n", "\n3 CONT ", $note)),
            true
        );
    }
}
