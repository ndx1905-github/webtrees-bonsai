<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\MapPresenter;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function response;

/**
 * The places of the family, for the map.
 */
final class MapData implements RequestHandlerInterface
{
    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, Validator::attributes($request)->user());

        return response((new MapPresenter($tree))->data())->withHeader('cache-control', 'private, no-store');
    }
}
