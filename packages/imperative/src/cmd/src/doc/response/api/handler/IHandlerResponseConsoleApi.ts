/*
* This program and the accompanying materials are made available under the terms of the
* Eclipse Public License v2.0 which accompanies this distribution, and is available at
* https://www.eclipse.org/legal/epl-v20.html
*
* SPDX-License-Identifier: EPL-2.0
*
* Copyright Contributors to the Zowe Project.
*
*/

import { IPromptOptions } from "./IPromptOptions";

/**
 * Pass this symbol as the last argument to `console.log` or `console.error` to remove control characters (including
 * escape sequences) from the message when it is written to a terminal. Use it for text from remote systems.
 * The symbol is not used as a format value. Buffered output, such as the JSON response, is unchanged.
 * @example
 * response.console.log("Spool content:\n%s", content, STRIP_CONTROL_CHARACTERS);
 */
export const STRIP_CONTROL_CHARACTERS = Symbol.for("@zowe/imperative/stripControlCharacters");

/**
 * Handler response API for console messages.
 * @export
 * @interface IHandlerResponseConsoleApi
 */
export interface IHandlerResponseConsoleApi {
    /**
     * Write a message to stdout (or buffers in silent/JSON mode). Automatically appends a newline to the message.
     * @param {string} message - The message (or format string) to write to stdout.
     * @param {...any[]} values - The format string values for substitution/formatting. If the last value is
     *                             `STRIP_CONTROL_CHARACTERS`, it is not formatted. Instead, control characters
     *                             (including escape sequences) are removed from the message when stdout is a
     *                             terminal. Use this for text from remote systems. Buffered output, such as the JSON
     *                             response, is unchanged.
     * @returns {string} - The verbatim message written.
     * @memberof IHandlerResponseConsoleApi
     */
    log(message: string | Buffer, ...values: any[]): string;
    /**
     * Write a message to stderr (or buffers in silent/JSON mode). Automatically appends a newline to the message.
     * @param {string} message - The message (or format string) to write to stderr
     * @param {...any[]} values - The format string values for substitution/formatting. If the last value is
     *                             `STRIP_CONTROL_CHARACTERS`, it is not formatted. Instead, control characters
     *                             (including escape sequences) are removed from the message when stderr is a
     *                             terminal. Use this for text from remote systems. Buffered output, such as the JSON
     *                             response, is unchanged.
     * @returns {string} - The verbatim message written.
     * @memberof IHandlerResponseConsoleApi
     */
    error(message: string | Buffer, ...values: any[]): string;
    /**
     * Writes an error header to stderr. The header is colorized (to red), appends a colon (e.g. "Syntax Error:"),
     * and a new line. The intention of the error header is to begin an error block of text with a "tag" (the header).
     * @param {string} message - The message as the header.
     * @param {string} [delimiter] - The a delimiter to print after the message (defaults to ":").
     * @returns {string}
     * @memberof IHandlerResponseConsoleApi
     */
    errorHeader(message: string, delimiter?: string): string;
    /**
     * Handles prompting for CLI handlers
     * @param {string} questionText
     * @param {IPromptOptions} [opts]
     * @returns {Promise<String>}
     * @memberof IHandlerResponseConsoleApi
     */
    prompt(questionText: string, opts?: IPromptOptions): Promise<string>;
}
