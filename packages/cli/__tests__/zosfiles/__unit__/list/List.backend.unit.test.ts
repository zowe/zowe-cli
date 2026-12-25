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

import { ZosmfBackend } from "@zowe/backend-for-zowe-sdk";
import { ListDefinition } from "../../../../src/zosfiles/list/List.definition";

describe("zos-files list backend support", () => {
    const zosmf = new ZosmfBackend({ params: {} as any }) as any;

    it.each(ListDefinition.children.map(child => [child.name, child] as const))(
        "%s selects a backend and needs only operations that z/OSMF implements", (_name, { profile }) => {
            expect(profile.optional).toEqual(["zosmf"]);
            expect(profile.backend.operations.length).toBeGreaterThan(0);
            for (const operation of profile.backend.operations) {
                const [group, method] = operation.split(".");
                expect(typeof zosmf[group]?.[method]).toBe("function");
            }
        });
});
