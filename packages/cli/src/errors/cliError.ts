import { ExitCode, type ExitCodeValue } from "./exitCodes.js";

/**
 * Error raised by a command for a failure it has already worded for the user.
 *
 * `formatMmeError` prints the message as `[mme] error: <message>` and exits
 * with `exitCode`, so a command can refuse an operation (an unsupported
 * format, a write that would lose data) without borrowing the usage-error or
 * `MmeError` paths.
 */
export type CliError = Error & {
  readonly name: "MmeCliError";
  /** Exit code the bin layer should use. */
  readonly exitCode: ExitCodeValue;
};

/** Arguments for {@link createCliError}. */
type Args = {
  /** User-facing message, without the `[mme] error: ` prefix. */
  readonly message: string;
  /** Exit code to report. Defaults to {@link ExitCode.Failure}. */
  readonly exitCode?: ExitCodeValue;
};

/**
 * Build a {@link CliError}.
 *
 * @returns A new `CliError`.
 */
export const createCliError = ({ message, exitCode = ExitCode.Failure }: Args): CliError => {
  const error = new Error(message);
  error.name = "MmeCliError";
  return Object.assign(error, { exitCode }) as CliError;
};

/**
 * Type guard for {@link CliError}.
 *
 * @param value - Arbitrary value (typically a caught error).
 * @returns `true` when `value` was produced by {@link createCliError}.
 */
export const isCliError = (value: unknown): value is CliError =>
  value instanceof Error && (value as { name?: unknown }).name === "MmeCliError";
