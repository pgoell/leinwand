import { parseArgs } from "node:util";
import * as z from "zod";
import { createServer, settingsFrom, Trouble } from "./server.ts";
import { TOOLS, type Tool } from "./tools.ts";

const HEAD = `bun src/agent/cli.ts <tool> [options]

Settings come from the environment:
  LEINWAND_URL    where leinwand runs (http://localhost:4640)
  LEINWAND_DECK   the deck (sample)
  LEINWAND_AGENT  the name that people see (Agent). Calls with the same name are
                  one writer, so give each of several agents a name of its own.`;

const fieldsOf = ({ input }: Tool) =>
  Object.entries(input).map(([name, schema]) => {
    const { type, description = "" } = z.toJSONSchema(schema as z.ZodType) as {
      type?: string;
      description?: string;
    };
    return {
      name,
      type,
      description,
      isOptional: (schema as z.ZodType).safeParse(undefined).success,
    };
  });

function manualOf(tool: Tool) {
  const options = fieldsOf(tool).map(({ name, type, description, isOptional }) => {
    const value = type === "boolean" ? "" : type === "string" ? " TEXT" : " JSON";
    return `  --${name}${value}  ${description}${isOptional ? " (optional)" : ""}`;
  });
  const file = tool.name === "picture" ? ["  --out FILE  Where the PNG goes (SLIDE.png)"] : [];
  return [tool.name, ...options, ...file, "", tool.description].join("\n");
}

const overview = () =>
  [
    HEAD,
    "",
    "Tools, each with its manual under `<tool> --help`:",
    ...TOOLS.map(
      ({ name, description }) => `  ${name.padEnd(14)} ${description.split(/[.:] /)[0]}`,
    ),
  ].join("\n");

function parsed(name: string, type: string | undefined, value: string | boolean) {
  if (type === "string" || typeof value === "boolean") return value;
  try {
    return JSON.parse(value);
  } catch (error) {
    throw new Trouble(`--${name} is not JSON: ${(error as Error).message}`);
  }
}

function inputFor(tool: Tool, args: string[]) {
  const fields = fieldsOf(tool);
  const options = Object.fromEntries(
    [...fields, { name: "out", type: "string" }].map(({ name, type }) => [
      name,
      { type: type === "boolean" ? ("boolean" as const) : ("string" as const) },
    ]),
  );
  let values: Record<string, string | boolean | undefined>;
  try {
    values = parseArgs({ args, options }).values as typeof values;
  } catch (error) {
    throw new Trouble((error as Error).message);
  }
  const given = Object.fromEntries(
    fields.flatMap(({ name, type }) => {
      const value = values[name];
      return value === undefined ? [] : [[name, parsed(name, type, value)]];
    }),
  );
  const { data, error } = z.object(tool.input).safeParse(given);
  if (error) throw new Trouble(z.prettifyError(error));
  return { input: data, out: values.out as string | undefined };
}

async function main([name, ...args]: string[]) {
  if (name === undefined || name === "--help" || name === "-h") return overview();
  const tool = TOOLS.find((each) => each.name === name);
  if (!tool) throw new Trouble(`There is no tool ${JSON.stringify(name)}.\n\n${overview()}`);
  if (args.includes("--help") || args.includes("-h")) return manualOf(tool);
  const { input, out } = inputFor(tool, args);
  const agent = process.env.LEINWAND_AGENT || "Agent";
  const actor = `cli-${new Bun.CryptoHasher("sha256").update(agent).digest("hex").slice(0, 12)}`;
  const { text, png } = await tool.run(createServer(settingsFrom(process.env, actor)), input);
  if (!png) return text;
  const file = out ?? `${input.slide}.png`;
  await Bun.write(file, png);
  return `${text} ${file}`;
}

try {
  console.log(await main(process.argv.slice(2)));
} catch (error) {
  if (!(error instanceof Trouble)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
