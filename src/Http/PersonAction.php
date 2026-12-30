<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\PersonEditor;
use Fig\Http\Message\StatusCodeInterface;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Exceptions\HttpBadRequestException;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function response;

/**
 * Writes the notes and events of one person.
 */
final class PersonAction implements RequestHandlerInterface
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

        $editor = new PersonEditor(Auth::checkIndividualAccess(Registry::individualFactory()->make($xref, $tree), true));
        $record = $body->string('record', $xref);
        $fact   = $body->string('fact', '');

        try {
            match ($body->string('action')) {
                'note'   => $editor->saveNote($fact, $body->string('note')),
                'event'  => $editor->saveEvent($record, $fact, $body->string('tag', ''), [
                    'date'  => $body->string('date', ''),
                    'note'  => $body->string('note', ''),
                    'place' => $body->string('place', ''),
                    'title' => $body->string('title', ''),
                    'value' => $body->string('value', ''),
                ] + ($body->string('kind', '') === '' ? [] : [
                    'cert' => $body->string('cert', ''),
                    'kind' => $body->string('kind', ''),
                    'unit' => $body->string('unit', ''),
                ])),
                'delete' => $editor->delete($record, $fact),
                default  => throw new HttpBadRequestException(),
            };
        } catch (HttpBadRequestException $exception) {
            // Nothing was written before the refusal.
            return response(['error' => $exception->getMessage()], StatusCodeInterface::STATUS_UNPROCESSABLE_ENTITY);
        }

        return response(['ok' => true]);
    }
}
