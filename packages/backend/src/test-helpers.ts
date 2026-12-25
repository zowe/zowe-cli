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

import { strict as assert } from "assert";
import { IMvsApi } from "./Apis";

/**
 * Check a listing against the nonempty, attribute-bearing rows supplied by a fake data source.
 * Configure the backend to read those rows for the supplied filter before running this check.
 */
export async function checkDataSet(
    backend: { mvs: Pick<IMvsApi, "dataSet"> },
    source: { filter: string; rows: readonly { dsname: string; [attribute: string]: string }[] }
): Promise<void> {
    assert(source.rows.length > 0 && source.rows.some(row => Object.keys(row).length > 1), "Provide rows with attributes");
    for (const attributes of [false, true]) {
        const response = await backend.mvs.dataSet(source.filter, { attributes });
        assert.equal(response.success, true);
        const { items, returnedRows } = response.apiResponse;
        assert(Array.isArray(items));
        assert.equal(returnedRows, items.length);
        assert.equal(items.length, source.rows.length);
        items.forEach((item, index) => {
            const expected = source.rows[index];
            assert.equal(typeof item.dsname, "string");
            assert.deepEqual(item, attributes ? expected : { dsname: expected.dsname });
            for (const value of Object.values(item)) {
                assert.equal(typeof value, "string");
            }
        });
    }
}
