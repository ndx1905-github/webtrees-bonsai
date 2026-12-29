<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\Photo;
use Bonsai\PhotoLibrary;
use Bonsai\Style;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\ViewResponseTrait;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Validator;
use Illuminate\Support\Collection;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function html_entity_decode;
use function strip_tags;

use const ENT_HTML5;
use const ENT_QUOTES;

/**
 * Photos that look the same, to keep the best version. The comparison is made in the browser.
 */
final class DuplicatesPage implements RequestHandlerInterface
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

        $library = new PhotoLibrary($tree);
        $links   = $library->links();
        $none    = ['people' => new Collection(), 'events' => new Collection(), 'families' => new Collection()];

        $photos = $library->photos()
            ->filter(static fn (Photo $photo): bool => $photo->media->canEdit() && !$photo->front()->isExternal())
            ->map(static fn (Photo $photo): array => [
                'id'        => $photo->media->xref(),
                'label'     => $photo->label($links[$photo->media->xref()] ?? $none),
                'url'       => PhotoPage::url($photo->media),
                'thumb'     => html_entity_decode($photo->front()->imageUrl(480, 480, 'contain'), ENT_QUOTES | ENT_HTML5),
                'image'     => html_entity_decode($photo->front()->downloadUrl('inline'), ENT_QUOTES | ENT_HTML5),
                'people'    => ($links[$photo->media->xref()] ?? $none)['people']->count(),
                'date'      => $photo->date()->isOK() ? html_entity_decode(strip_tags($photo->date()->display()), ENT_QUOTES | ENT_HTML5) : '',
                'back'      => $photo->back() !== null,
                'different' => $photo->values(Photo::DIFFERENT),
            ])
            ->values()
            ->all();

        $this->layout = $this->module->name() . '::layout';

        return $this->viewResponse($this->module->name() . '::duplicates', [
            'chosen' => Validator::queryParams($request)->string('with', ''),
            'module' => $this->module,
            'photos' => $photos,
            'style'  => Style::fromPreference($user->getPreference(Style::USER_PREFERENCE)),
            'title'  => I18N::translate('Duplicate photos'),
            'tree'   => $tree,
        ]);
    }
}
