<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\PhotoLibrary;
use Bonsai\Style;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\ViewResponseTrait;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Services\PhpService;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function min;

/**
 * All the photos of the family, and the import of new ones.
 */
final class PhotosPage implements RequestHandlerInterface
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

        $xref   = Validator::queryParams($request)->isXref()->string('person', '');
        $person = $xref === '' ? null : Auth::checkIndividualAccess(Registry::individualFactory()->make($xref, $tree));

        $library = new PhotoLibrary($tree);
        $php     = new PhpService();

        $this->layout = $this->module->name() . '::layout';

        return $this->viewResponse($this->module->name() . '::photos', [
            'can_edit'   => Auth::isEditor($tree, $user),
            'can_upload' => Auth::canUploadMedia($tree, $user),
            'links'      => $library->links(),
            'max_size'   => min($php->postMaxSize(), $php->uploadMaxFilesize()),
            'module'     => $this->module,
            'person'     => $person?->canEdit() ? $person : null,
            'photos'     => $library->photos(),
            'style'      => Style::fromPreference($user->getPreference(Style::USER_PREFERENCE)),
            'title'      => I18N::translate('Photos'),
            'tree'       => $tree,
        ]);
    }
}
