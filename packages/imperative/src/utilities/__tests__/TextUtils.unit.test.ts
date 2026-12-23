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

const tableObjects = [
    { header1: "value1", 2: "value2", header3: "value3" },
    { header1: "value1", 2: "value2", header3: "value3" },
    { header1: "value1", 2: "value2", header3: "value3" },
];

import { TextUtils } from "../src/TextUtils";

const beforeForceColor = process.env.FORCE_COLOR;

describe("TextUtils", () => {

    beforeEach(() => {
        TextUtils.chalk.level = 0;
        process.env.FORCE_COLOR = "";
    });

    afterEach(() => {
        process.env.FORCE_COLOR = beforeForceColor;
    });

    it("should be able to color text yellow", () => {
        TextUtils.chalk.level = 1; // set basic color mode for OS independence
        const text = TextUtils.chalk.yellow("highlighting with chalk") + " hello";
        expect(text).toMatchSnapshot();
    });

    it("should be able to color text red", () => {
        TextUtils.chalk.level = 1; // set basic color mode for OS independence
        const text = TextUtils.chalk.red("highlighting with chalk") + " hello";
        expect(text).toMatchSnapshot();
    });

    it("should grab headers from object properties", () => {
        TextUtils.chalk.level = 0; // turn off color
        const color = "yellow"; // any color
        const table = TextUtils.getTable(tableObjects, color);
        expect(table).toMatchSnapshot();
    });

    it("should accept headers from user", () => {
        TextUtils.chalk.level = 0; // turn off color
        const color = "yellow"; // any color
        const headers = ["header1", "2", "header3"];
        const table = TextUtils.getTable(tableObjects, color, Infinity, true, false, false, headers);
        expect(table).toMatchSnapshot();
    });

    it("should render falsy-but-meaningful values such as 0 and false", () => {
        TextUtils.chalk.level = 0; // turn off color
        const objects = [{ count: 0, enabled: false, name: "row1" }];
        const table = TextUtils.getTable(objects, "yellow", Infinity, false);
        expect(table).toContain("0");
        expect(table).toContain("false");
        expect(table).toContain("row1");
    });

    it("should render an empty cell for null and undefined values", () => {
        TextUtils.chalk.level = 0; // turn off color
        const objects = [{ absent: null as any, missing: undefined as any, name: "row1" }];
        const table = TextUtils.getTable(objects, "yellow", Infinity, false);
        expect(table).not.toContain("null");
        expect(table).not.toContain("undefined");
        expect(table).toContain("row1");
    });

    it("should right-align numeric columns and left-align non-numeric columns", () => {
        TextUtils.chalk.level = 0;
        const numericTableObjects = [
            { item: "Widget A", quantity: 15, price: "12.50" },
            { item: "Widget B", quantity: 120, price: "3.00" }
        ];
        const table = TextUtils.getTable(numericTableObjects, "yellow");
        expect(table).toContain("Widget A       15 12.50");
        expect(table).toContain("Widget B      120  3.00");
    });

    it("should left-align columns with mixed numeric and non-numeric data", () => {
        TextUtils.chalk.level = 0;
        const mixedTableObjects = [
            { item: "Widget A", code: "100" },
            { item: "Widget B", code: "N/A" }
        ];
        const table = TextUtils.getTable(mixedTableObjects, "yellow");
        expect(table).toContain("Widget A 100");
        expect(table).toContain("Widget B N/A");
    });

    it(".wordWrap should properly wrap any given text", () => {
        TextUtils.chalk.level = 0; // turn off color
        const text = "testing can be interesting";
        const expected = "++testing\n++can be\n++interesting";
        const results = TextUtils.wordWrap(text, 10, "++");
        expect(results).toEqual(expected);
    });

    it(".indentLines should properly indent any given text", () => {
        TextUtils.chalk.level = 0; // turn off color
        const text = "testing\ncan be\ninteresting";
        const expected = "----testing\n----can be\n----interesting";
        const results = TextUtils.indentLines(text, "----");
        expect(results).toEqual(expected);
    });

    it("should set chalk level to 0 if FORCE_COLOR is 0", () => {
        process.env.FORCE_COLOR = "0";
        expect(TextUtils.chalk.level).toEqual(0);
    });

    it("should set chalk level to 1 if FORCE_COLOR is 1", () => {
        process.env.FORCE_COLOR = "1";
        expect(TextUtils.chalk.level).toEqual(1);
    });

    it("should set chalk level to 2 if FORCE_COLOR is 2", () => {
        process.env.FORCE_COLOR = "2";
        expect(TextUtils.chalk.level).toEqual(2);
    });

    it("should set chalk level to 3 if FORCE_COLOR is 3", () => {
        process.env.FORCE_COLOR = "3";
        expect(TextUtils.chalk.level).toEqual(3);
    });

    it("should not set chalk level to 4 if FORCE_COLOR is 4", () => {
        process.env.FORCE_COLOR = "4";
        expect(TextUtils.chalk.level).not.toEqual(4);
    });

    it("should not set chalk level to fake if FORCE_COLOR is fake", () => {
        process.env.FORCE_COLOR = "fake";
        expect(TextUtils.chalk.level).not.toEqual("fake");
    });

    describe("hasNonBlankValue", () => {
        it("should return false if an undefined variable is supplied", () => {
            expect(TextUtils.hasNonBlankValue(undefined)).toBe(false);
        });

        it("should return false if null is supplied", () => {
            expect(TextUtils.hasNonBlankValue(null)).toBe(false);
        });

        it("should return false if blank value is supplied", () => {
            expect(TextUtils.hasNonBlankValue("   ")).toBe(false);
        });

        it("should return true if non-blank variable is supplied", () => {
            expect(TextUtils.hasNonBlankValue("   some characters   ")).toBe(true);
        });
    });

    describe("stripControlCharacters", () => {
        it("should remove complete escape sequences without leaving parameter text behind", () => {
            const text = "\u001b[1;31mred\u001b[0m \u001b[2J\u001b[10;1Hmoved \u001b]0;title\u0007titled \u009b2Kcleared";
            expect(TextUtils.stripControlCharacters(text)).toBe("red moved titled cleared");
        });

        it("should remove every control character other than tabs, line breaks, and page breaks", () => {
            const keptChars = [0x09, 0x0a, 0x0b, 0x0c, 0x0d];
            const controlChars: string[] = [];
            for (let code = 0; code <= 0x9f; code++) {
                const isRemoved = code < 0x20 ? !keptChars.includes(code) : code >= 0x7f;
                if (isRemoved) {
                    controlChars.push(String.fromCharCode(code));
                }
            }
            expect(TextUtils.stripControlCharacters(controlChars.join("x"))).toBe("x".repeat(controlChars.length - 1));
        });

        it("should keep printable text, tabs, line breaks, and page breaks", () => {
            const text = "Col1\tCol2\r\nLine 2 with ünïcödé, 日本語, and 🙂 ~!@#$%^&*()[]{};:'\",.<>/?\\|`\n" +
                "PAGE ONE\fPAGE TWO\u000bPAGE THREE\n";
            expect(TextUtils.stripControlCharacters(text)).toBe(text);
        });

        it("should return null and undefined unchanged", () => {
            expect(TextUtils.stripControlCharacters(null)).toBeNull();
            expect(TextUtils.stripControlCharacters(undefined)).toBeUndefined();
        });
    });
});
