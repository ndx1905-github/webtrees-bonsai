<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\Photo;
use Bonsai\PhotoEditor;
use Bonsai\PhotoPresenter;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Exceptions\HttpBadRequestException;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function array_key_exists;
use function response;

/**
 * Changes one photo, and answers with its new state.
 */
final class PhotoAction implements RequestHandlerInterface
{
    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $xref = Validator::attributes($request)->isXref()->string('xref');
        $body = Validator::parsedBody($request);

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, Validator::attributes($request)->user());

        $media  = Auth::checkMediaAccess(Registry::mediaFactory()->make($xref, $tree), true);
        $editor = Registry::container()->get(PhotoEditor::class);

        switch ($body->string('action')) {
            case 'face':
                // Moves, names or forgets a face: the old answer is replaced by the new one.
                $old    = $body->string('old', '');
                $person = $body->string('person', '');
                $frame  = $body->string('box', '');
                $box    = Photo::box($frame);

                if ($frame !== '' && $box === null) {
                    throw new HttpBadRequestException();
                }

                if ($person !== '') {
                    $editor->addPerson($media, $person, $box);
                } elseif ($box !== null) {
                    $editor->addUnknownFace($media, $box);
                }

                if ($old !== '' && $old !== $person) {
                    $editor->removeFace($media, $old);
                }
                break;

            case 'details':
                // Only the fields that are sent change, so that several photos can share a date or a place.
                $sent = (array) $request->getParsedBody();

                if (array_key_exists('date', $sent)) {
                    $editor->setDate($media, $body->string('date'));
                }

                if (array_key_exists('title', $sent)) {
                    $editor->setTitle($media, $body->string('title'));
                }

                if (array_key_exists('place', $sent)) {
                    $editor->setPlace($media, $body->string('place'));
                }
                break;

            case 'portrait':
                $editor->setPortrait($media, $body->string('person'));
                break;

            case 'event':
                $editor->linkEvent($media, $body->string('event'), $body->boolean('linked', false));
                break;

            case 'delete':
                $editor->delete($media);

                return response(['xref' => $media->xref()]);

            case 'version':
                $editor->showVersion($media, $body->string('file'));
                break;

            case 'transcript':
                $editor->setTranscript($media, $body->string('transcript'));
                break;

            default:
                throw new HttpBadRequestException();
        }

        return response((new PhotoPresenter(new Photo($media)))->data());
    }
}
