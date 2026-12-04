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
import { ConfigSchema } from "../../../../../config";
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
        config.api.layers.activateOrDefault(params.arguments.userConfig, params.arguments.globalConfig);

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
}
