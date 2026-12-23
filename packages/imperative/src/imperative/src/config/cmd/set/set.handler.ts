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
        config.api.layers.activate(params.arguments.userConfig, params.arguments.globalConfig);

        // Only an update to an existing secure field can go directly to the vault.
        const alreadySecure = config.api.secure.secureFields().includes(params.arguments.property);
        const secure = params.arguments.secure ?? alreadySecure;
        if (!secure || !alreadySecure) {
            ConfigUtils.assertConfigEditAllowed("set", "Only properties already listed as secure can be updated in the vault.");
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
