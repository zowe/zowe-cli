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

import { ConfigurationValidator } from "../src/ConfigurationValidator";

describe("ConfigurationValidator.getValidBackends", () => {
    const valid = { profileType: "extra", module: __filename };

    it("returns the backends of a valid plug-in", () => {
        expect(ConfigurationValidator.getValidBackends({ backends: [valid] })).toEqual([valid]);
    });

    it.each([undefined, {}, { backends: "extra" }, { backends: [valid, { profileType: "broken" }] }])("rejects %j as a whole", config => {
        expect(ConfigurationValidator.getValidBackends(config as any)).toEqual([]);
    });
});
