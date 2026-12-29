<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\PhotoEditor;
use Fig\Http\Message\StatusCodeInterface;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Exceptions\HttpAccessDeniedException;
use Fisharebest\Webtrees\Http\Exceptions\HttpBadRequestException;
use Fisharebest\Webtrees\Media;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function array_map;
use function array_unique;
use function array_values;
use function count;
use function explode;
use function response;

/**
 * Merges several versions of a photo, or remembers that they are different photos.
 */
final class DuplicatesAction implements RequestHandlerInterface
{
    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $body = Validator::parsedBody($request);

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, Validator::attributes($request)->user());

        // The first photo is the one to keep.
        $photos = array_map(
            static fn (string $xref): Media => Auth::checkMediaAccess(Registry::mediaFactory()->make($xref, $tree), true),
            array_values(array_unique(explode(' ', $body->string('photos'))))
        );

        if (count($photos) < 2) {
            throw new HttpBadRequestException();
        }

        $editor = Registry::container()->get(PhotoEditor::class);
        $kept   = $photos[0];

        if ($body->string('action') === 'different') {
            $editor->markDifferent($photos);
        } else {
            unset($photos[0]);

            try {
                $editor->merge($kept, $photos);
            } catch (HttpAccessDeniedException $exception) {
                return response(['error' => $exception->getMessage()], StatusCodeInterface::STATUS_FORBIDDEN);
            }
        }

        return response(['xref' => $kept->xref(), 'url' => PhotoPage::url($kept)]);
    }
}
