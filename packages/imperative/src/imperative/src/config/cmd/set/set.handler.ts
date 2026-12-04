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

import * as JSONC from "comment-json";
import { Censor } from "../../../../../censor";
import { ICommandHandler, IHandlerParameters } from "../../../../../cmd";
import { Config, ConfigSchema } from "../../../../../config";
import { ConfigUtils } from "../../../../../config/src/ConfigUtils";
import { ImperativeError } from "../../../../../error";
import { ImperativeConfig } from "../../../../../utilities";

export default class SetHandler implements ICommandHandler {

    /**
     * Process the command and input.
     *
     * @param {IHandlerParameters} params Parameters supplied by yargs
     *
     * @throws {ImperativeError}
     */
    public async process(params: IHandlerParameters): Promise<void> {

        // Create the config, load the secure values, and activate the desired layer
        const config = ImperativeConfig.instance.config;
        let userConfig: boolean = params.arguments.userConfig;
        let globalConfig: boolean = params.arguments.globalConfig;
        if (userConfig == null && globalConfig == null) {
            ({ user: userConfig, global: globalConfig } = await this.chooseDefaultLayer(params, config));
        }
        config.api.layers.activate(userConfig ?? false, globalConfig ?? false);

        // Store the value securely if --secure was passed or the property name is in secure array
        let secure = params.arguments.secure;
        if (secure == null) {
            secure = config.api.secure.secureFields().includes(params.arguments.property);
        }

        // Refuse to store a sensitive property (e.g. password) in plain text unless the user explicitly opts out.
        // If no credential manager is enabled, secure storage is unavailable, so plain text is the only option.
        if (!secure && params.arguments.secure !== false && !config.api.secure.loadFailed) {
            const propName = params.arguments.property.split(".").pop();
            if (Censor.isSecureValue(propName) || Censor.isSpecialValue(params.arguments.property)) {
                throw new ImperativeError({
                    msg: `The property '${params.arguments.property}' is sensitive and would be stored in plain text.`,
                    additionalDetails: "Use the --secure option to store it securely, " +
                        "or the --no-secure option to store it in plain text anyway."
                });
            }
        }

        // Setup the credential vault API for the config
        if (secure && config.api.secure.loadFailed) {
            throw ConfigUtils.secureSaveError();
        }

        // Get the value to set
        let value: string;
        if (params.arguments.value) {
            value = params.arguments.value;
        } else {
            value = await params.response.console.prompt(`Please enter the value for ${params.arguments.property}: `, { hideText: secure });
        }

        if (params.arguments.json) {
            try {
                // Typecasting because of this issue: https://github.com/kaelzhang/node-comment-json/issues/42
                value = JSONC.parse(value, null, true) as any;
            } catch (e) {
                throw new ImperativeError({ msg: `could not parse JSON value: ${e.message}` });
            }
        } else {
            value = ConfigUtils.coercePropValue(value, ConfigSchema.findPropertyType(params.arguments.property, config.properties));
        }

        // Set the value in the config, save the secure values, write the config layer
        config.set(params.arguments.property, value, { secure });

        await config.save();
    }

    /**
     * Choose the layer to use when neither --user-config nor --global-config was specified.
     * Defaults to the project config. If the highest-priority existing layer is something other
     * than the project config, the choice is ambiguous, so an interactive terminal user is asked
     * which layer to use (with the project config as the default). Without an interactive
     * terminal, the project config is used without prompting.
     *
     * @param params Parameters supplied by yargs
     * @param config The loaded config
     * @returns The user and global flags that identify the layer to activate
     */
    private async chooseDefaultLayer(params: IHandlerParameters, config: Config): Promise<{ user: boolean, global: boolean }> {
        const project = { user: false, global: false };
        const highest = config.layers.find((layer) => layer.exists);
        if (highest == null || !highest.user && !highest.global) {
            return project;
        }
        if (!process.stdin.isTTY || !process.stdout.isTTY) {
            return project;
        }

        // Offer the project and global configs, plus user configs only if they exist
        const choices = [
            { label: "Project config", user: false, global: false, always: true },
            { label: "Project user config", user: true, global: false, always: false },
            { label: "Global config", user: false, global: true, always: true },
            { label: "Global user config", user: true, global: true, always: false }
        ].map((choice) => {
            const layer = config.layers.find((l) => l.user === choice.user && l.global === choice.global);
            return { ...choice, layer, description: `${choice.label} (${layer.path})${layer.exists ? "" : " [does not exist yet]"}` };
        }).filter((choice) => choice.always || choice.layer.exists);
        const highestLabel = choices.find((choice) => choice.user === highest.user && choice.global === highest.global).label;

        const maxAttempts = 3;
        const question = `The highest-priority existing config is the ${highestLabel.toLowerCase()} (${highest.path}).\n` +
            `Which config do you want to set the property in?\n` +
            choices.map((choice, idx) => `  ${idx + 1}) ${choice.description}${idx === 0 ? " [default]" : ""}`).join("\n") +
            `\nEnter a number [1]: `;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const answer = (await params.response.console.prompt(question) ?? "").trim();
            if (answer === "") {
                return project;
            }
            const selected = choices[Number(answer) - 1];
            if (/^\d+$/.test(answer) && selected != null) {
                return { user: selected.user, global: selected.global };
            }
            params.response.console.log(`Invalid selection '${answer}'.`);
        }
        throw new ImperativeError({
            msg: "No valid config layer was selected.",
            additionalDetails: "Specify --user-config and/or --global-config to choose the layer."
        });
    }
}
