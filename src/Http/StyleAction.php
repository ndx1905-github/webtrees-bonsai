<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\Style;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function redirect;

/**
 * Saves the visual style of the current user. It does not affect anybody else.
 */
final class StyleAction implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $user  = Validator::attributes($request)->user();
        $style = Validator::parsedBody($request)->string('style');
        $url   = Validator::parsedBody($request)->isLocalUrl()->string('url');

        $user->setPreference(Style::USER_PREFERENCE, Style::fromPreference($style)->value);

        return redirect($url);
    }
}
