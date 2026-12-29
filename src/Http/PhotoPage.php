<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\Photo;
use Bonsai\PhotoLibrary;
use Bonsai\PhotoPresenter;
use Bonsai\Style;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Exceptions\HttpNotFoundException;
use Fisharebest\Webtrees\Http\ViewResponseTrait;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function e;
use function route;

/**
 * One photo: who is on it, when and where it was taken, and what is written on the back.
 */
final class PhotoPage implements RequestHandlerInterface
{
    use ViewResponseTrait;

    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public static function url(Media $media): string
    {
        return route(self::class, ['tree' => $media->tree()->name(), 'xref' => $media->xref()]);
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();
        $xref = Validator::attributes($request)->isXref()->string('xref');

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, $user);

        $media   = Auth::checkMediaAccess(Registry::mediaFactory()->make($xref, $tree));
        $photo   = new Photo($media);
        $library = new PhotoLibrary($tree);

        if ($photo->front() === null) {
            throw new HttpNotFoundException();
        }

        $this->layout = $this->module->name() . '::layout';

        return $this->viewResponse($this->module->name() . '::photo', [
            'can_edit'   => $media->canEdit(),
            'can_upload' => $media->canEdit() && Auth::canUploadMedia($tree, $user),
            'data'       => (new PhotoPresenter($photo))->data(),
            'module'     => $this->module,
            'next'       => $library->neighbor($media, 1),
            'photo'      => $photo,
            'previous'   => $library->neighbor($media, -1),
            'style'      => Style::fromPreference($user->getPreference(Style::USER_PREFERENCE)),
            'title'      => e($photo->label()),
            'tree'       => $tree,
        ]);
    }
}
