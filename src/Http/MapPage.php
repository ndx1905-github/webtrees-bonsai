<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\Style;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\ViewResponseTrait;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Module\ModuleMapProviderInterface;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\ModuleService;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * The map of the places where people lived.
 */
final class MapPage implements RequestHandlerInterface
{
    use ViewResponseTrait;

    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, $user);

        $this->layout = $this->module->name() . '::layout';

        return $this->viewResponse($this->module->name() . '::map', [
            'can_edit'   => Auth::isEditor($tree, $user),
            // The coordinates are shared by all the trees of the site: webtrees keeps them for its administrators.
            'can_locate' => Auth::isAdmin($user),
            'module'     => $this->module,
            'person'     => Validator::queryParams($request)->isXref()->string('person', ''),
            'place'      => Validator::queryParams($request)->string('place', ''),
            'style'      => Style::fromPreference($user->getPreference(Style::USER_PREFERENCE)),
            'tiles'      => self::tiles(),
            'title'      => I18N::translate('Places'),
            'tree'       => $tree,
        ]);
    }

    /**
     * The detailed map that the administrator chose in webtrees, if there is one.
     */
    public static function tiles(): object|null
    {
        foreach (Registry::container()->get(ModuleService::class)->findByInterface(ModuleMapProviderInterface::class) as $provider) {
            foreach ($provider->leafletJsTileLayers() as $layer) {
                if (($layer->default ?? false) && isset($layer->url)) {
                    return $layer;
                }
            }
        }

        return null;
    }
}
