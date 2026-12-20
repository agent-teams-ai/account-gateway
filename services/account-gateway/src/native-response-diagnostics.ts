import { strictJSON } from "./facade-ingress.ts";
import { object } from "./native-wire.ts";
import { identifier, uuid } from "./domain.ts";

const rateLimitSources = new Set([
  "openrouter_free_models_per_day",
  "openrouter_free_models_per_minute",
  "free-models-per-day",
  "free-models-per-min",
  "upstream_provider_shared_pool",
  "upstream_provider",
  "openrouter_rate_limit",
  "openrouter_ddos_protection",
]);
const rateLimitHeaders = new Set([
  "Retry-After",
  "X-RateLimit-Limit",
  "X-RateLimit-Remaining",
  "X-RateLimit-Reset",
  "X-RateLimit-Limit-Requests",
  "X-RateLimit-Remaining-Requests",
  "X-RateLimit-Reset-Requests",
]);
function rateLimitEvidence(value: unknown): Record<string, unknown> {
  object(value, [], ["limit_source", "headers"]);
  const row = value as Record<string, unknown>;
  if (
    row.limit_source !== undefined &&
    (typeof row.limit_source !== "string" || !rateLimitSources.has(row.limit_source))
  ) {
    throw new Error("invalid rate limit source");
  }
  const headers: Record<string, string> = {};
  if (row.headers !== undefined) {
    object(row.headers, [], [...rateLimitHeaders]);
    for (const [key, item] of Object.entries(row.headers as Record<string, unknown>)) {
      if (typeof item !== "string" || !/^[0-9]{1,16}(\.[0-9]{1,3})?$/.test(item)) {
        throw new Error("invalid rate limit header");
      }
      headers[key] = item;
    }
  }
  return {
    ...(row.limit_source === undefined ? {} : { limit_source: row.limit_source }),
    ...(Object.keys(headers).length ? { headers } : {}),
  };
}

const phases = new Set([
  "transport",
  "invalid_response",
  "http_status",
  "body_read",
  "body_limit",
  "invalid_final",
  "invalid_content_type",
  "sse_frame_limit",
  "sse_invalid_frame",
  "sse_invalid_event",
  "sse_provider_failure",
  "sse_incomplete",
  "sse_read",
  "deadline",
  "downstream_write",
  "downstream_flush",
]);

// Pre-dispatch refusals carry only a closed phase; no request or account data.
const admissionPhases = new Set([
  "admission_payload",
  "admission_input",
  "admission_tools",
  "admission_mapping",
  "admission_descriptor",
  "admission_credential",
  "admission_lifetime",
  "admission_catalog_unavailable",
  "admission_catalog_expired",
  "admission_catalog_policy",
  "admission_dispatch_target",
  "admission_account_lock",
  "admission_account_changed",
  "admission_replay",
  "admission_runtime",
]);
for (const phase of admissionPhases) {
  phases.add(phase);
}

const oauthPhases = new Set([
  "exchange_transport",
  "exchange_http_status",
  "exchange_body_read",
  "exchange_body_limit",
  "exchange_json_shape",
  "exchange_token_fields",
  "exchange_scopes",
  "exchange_bundle",
  "stage_metadata",
  "stage_identity",
  "stage_custody",
  "stage_conflict",
  "stage_repository",
]);
const oauthConflictReasons = new Set([
  "connect_scope_mismatch",
  "connect_binding_read_failed",
  "connect_binding_mismatch",
  "principal_claim_scope_mismatch",
  "logical_claim_conflict",
  "reservation_readback_failed",
  "reservation_commitment_mismatch",
  "replay_mismatch",
  "unclassified",
]);
const oauthIntentFields = ["consumer", "account_ref", "generation", "operation_ref"];

const readErrorReasons = new Set([
  "idle_expired",
  "context_canceled",
  "context_deadline",
  "unexpected_eof",
  "body_after_close",
  "connection_closed",
  "transport_timeout",
  "compression_error",
  "other",
]);
const transportErrorReasons = new Set([
  "context_canceled",
  "context_deadline",
  "eof",
  "unexpected_eof",
  "connection_reset",
  "connection_closed",
  "broken_pipe",
  "connection_refused",
  "transport_timeout",
  "other",
]);
const upstreamConnections = new Set(["not_obtained", "new", "reused"]);
const transportRequiredFields = [
  "transport_error_reason",
  "upstream_connection",
  "upstream_request_written",
  "upstream_response_started",
];
const transportFields = [...transportRequiredFields, "native_entered"];

const upstreamMediaCategories = new Set(["missing", "json", "html", "sse", "other"]);
const upstreamBodyShapes = new Set(["empty", "json", "sse", "html", "other"]);
const upstreamBodyPrefixes = new Set([
  "json_prefix",
  "sse_prefix",
  "html_prefix",
  "gzip_prefix",
  "zstd_prefix",
  "binary",
  "text",
  "empty",
]);

const providerErrorCategories = new Set([
  "empty_error_body",
  "sse_error_body",
  "html_error_body",
  "unhandled_error_encoding",
  "body_read_failed",
  "body_limit",
  "invalid_error_json",
  "code_mode_rejected",
  "authentication_rejected",
  "model_rejected",
  "parameter_service_tier",
  "parameter_max_output_tokens",
  "parameter_parallel_tool_calls",
  "parameter_context_management",
  "responses_lite_required",
  "unsupported_parameter",
  "invalid_request",
  "unknown",
]);

const providerErrorShapes = new Set([
  "root_error_object",
  "response_error_object",
  "flat_error_object",
  "non_object",
  "unrecognized_object",
  "ambiguous",
]);
const providerErrorParameters = new Set([
  "service_tier",
  "max_output_tokens",
  "parallel_tool_calls",
  "context_management",
  "tools",
  "input",
  "reasoning",
  "model",
  "store",
  "instructions",
  "stream",
  "text",
  "tool_choice",
  "truncation",
  "previous_response_id",
  "prompt_cache_key",
  "prompt_cache_retention",
  "include",
  "metadata",
  "background",
  "temperature",
  "top_p",
  "missing",
  "other",
]);

const unsupportedCodexFields = [
  "max_output_tokens",
  "max_completion_tokens",
  "temperature",
  "top_p",
  "frequency_penalty",
  "presence_penalty",
  "chat_template_kwargs",
  "user",
  "metadata",
  "prompt_cache_retention",
  "safety_identifier",
  "stream_options",
  "truncation",
  "stop_sequences",
];
const shapeFields = [
  "canonical_object",
  "instructions_present",
  "instructions_string",
  "instructions_nonblank",
];

// Provider 4xx/5xx facts from native: closed values, field names and short
// whitelisted provider identifiers only. Every field is re-validated here and
// the record is rebuilt, so request values or provider bodies never escape.
const providerRejectionRequired = [
  "event",
  "provider",
  "endpoint_kind",
  "http_status",
  "request_fields",
  "tools_present",
  "tools_count",
  "stream",
  "request_bytes",
  "reasoning_present",
  "response_format_present",
];
const providerRejectionTokens = ["platform", "upstream_model", "provider_error_upstream_name"];
const providerRejectionErrorTokens = ["provider_error_type", "provider_error_code"];
const providerRejectionBooleans = [
  "tools_present",
  "stream",
  "reasoning_present",
  "response_format_present",
];
const providerRejectionToken = /^[A-Za-z0-9_.:/-]{1,120}$/;
// Native exports error type/code as lowercase identifiers only.
const providerRejectionErrorToken = /^[a-z0-9_.:/-]{1,120}$/;
// Native keeps only fixed lowercase protocol terms and masks every other word
// as "*": no digits or capitals can appear in an accepted message.
const providerRejectionMessage = /^[a-z_ .,:;()'=*]{1,160}$/;
// The exact public top-level request parameter set native may report.
const providerRejectionFields = new Set([
  "model",
  "input",
  "instructions",
  "messages",
  "stream",
  "stream_options",
  "tools",
  "tool_choice",
  "parallel_tool_calls",
  "reasoning",
  "reasoning_effort",
  "text",
  "response_format",
  "include",
  "store",
  "previous_response_id",
  "conversation",
  "prompt",
  "prompt_cache_key",
  "prompt_cache_retention",
  "service_tier",
  "max_output_tokens",
  "max_tokens",
  "max_completion_tokens",
  "max_tool_calls",
  "temperature",
  "top_p",
  "top_k",
  "top_logprobs",
  "logprobs",
  "logit_bias",
  "frequency_penalty",
  "presence_penalty",
  "repetition_penalty",
  "min_p",
  "seed",
  "stop",
  "n",
  "user",
  "metadata",
  "safety_identifier",
  "truncation",
  "background",
  "context_management",
  "modalities",
  "audio",
  "prediction",
  "web_search_options",
  "functions",
  "function_call",
  "chat_template_kwargs",
  "thinking",
  "enable_thinking",
  "provider",
  "models",
  "route",
  "transforms",
  "plugins",
  "usage",
  "verbosity",
]);
const endpointKinds = new Set(["responses", "chat_completions"]);

function providerRejection(value: unknown): string | undefined {
  if (
    value === null ||
    typeof value !== "object" ||
    (value as Record<string, unknown>).event !== "gateway_native_provider_rejection"
  ) {
    return undefined;
  }
  const row = object(value, providerRejectionRequired, [
    "request_ref",
    "provider_error_message",
    "provider_error_param",
    ...providerRejectionTokens,
    ...providerRejectionErrorTokens,
  ]);
  if (Object.hasOwn(row, "request_ref")) {
    identifier(row.request_ref);
  }
  for (const key of ["provider", ...providerRejectionTokens]) {
    if (
      Object.hasOwn(row, key) &&
      (typeof row[key] !== "string" || !providerRejectionToken.test(row[key]))
    ) {
      throw new Error("invalid provider rejection token");
    }
  }
  for (const key of providerRejectionErrorTokens) {
    if (
      Object.hasOwn(row, key) &&
      (typeof row[key] !== "string" || !providerRejectionErrorToken.test(row[key]))
    ) {
      throw new Error("invalid provider rejection error token");
    }
  }
  const param = row.provider_error_param;
  if (
    Object.hasOwn(row, "provider_error_param") &&
    (typeof param !== "string" || (param !== "redacted" && !providerRejectionFields.has(param)))
  ) {
    throw new Error("invalid provider rejection parameter");
  }
  if (
    Object.hasOwn(row, "provider_error_message") &&
    (typeof row.provider_error_message !== "string" ||
      !providerRejectionMessage.test(row.provider_error_message))
  ) {
    throw new Error("invalid provider rejection message");
  }
  const status = row.http_status;
  const fields = row.request_fields;
  if (
    typeof row.endpoint_kind !== "string" ||
    !endpointKinds.has(row.endpoint_kind) ||
    !Number.isSafeInteger(status) ||
    (status as number) < 400 ||
    (status as number) > 599 ||
    !Array.isArray(fields) ||
    fields.length > providerRejectionFields.size + 1 ||
    !fields.every(
      (field) =>
        typeof field === "string" && (field === "other" || providerRejectionFields.has(field)),
    ) ||
    new Set(fields).size !== fields.length ||
    !Number.isSafeInteger(row.tools_count) ||
    (row.tools_count as number) < 0 ||
    !Number.isSafeInteger(row.request_bytes) ||
    (row.request_bytes as number) < 0 ||
    !providerRejectionBooleans.every((key) => typeof row[key] === "boolean")
  ) {
    throw new Error("invalid provider rejection");
  }
  const optional = (key: string) => (Object.hasOwn(row, key) ? { [key]: row[key] } : {});
  return (
    JSON.stringify({
      event: "gateway_native_provider_rejection",
      ...optional("request_ref"),
      provider: row.provider,
      ...optional("platform"),
      ...optional("upstream_model"),
      endpoint_kind: row.endpoint_kind,
      http_status: status,
      ...optional("provider_error_type"),
      ...optional("provider_error_code"),
      ...optional("provider_error_param"),
      ...optional("provider_error_message"),
      ...optional("provider_error_upstream_name"),
      request_fields: [...(fields as string[])],
      tools_present: row.tools_present,
      tools_count: row.tools_count,
      stream: row.stream,
      request_bytes: row.request_bytes,
      reasoning_present: row.reasoning_present,
      response_format_present: row.response_format_present,
    }) + "\n"
  );
}

// Private native stderr contract only. Reconstruct accepted fields so provider
// bodies, arbitrary native logger output and malformed records never escape.
export function nativeResponseDiagnostics(
  write: (record: string) => void,
): (chunk: Buffer) => void {
  let pending = Buffer.alloc(0),
    oversized = false;
  const accept = (line: Buffer) => {
    let record: string;
    try {
      const parsed = strictJSON(line, true);
      const rejection = providerRejection(parsed);
      if (rejection !== undefined) {
        record = rejection;
      } else {
        const row = object(
          parsed,
          ["event"],
          [
            "phase",
            "http_status",
            "request_ref",
            "rate_limit",
            "reason",
            ...oauthIntentFields,
            "provider_error_category",
            "provider_error_shape",
            "provider_error_parameter",
            "read_error_reason",
            ...transportFields,
            "upstream_media_category",
            "upstream_body_shape",
            "upstream_body_prefix",
            ...shapeFields,
            "unsupported_fields_present",
          ],
        );
        if (row.event === "gateway_native_codex_request_shape") {
          object(row, ["event", ...shapeFields, "unsupported_fields_present"]);
          const fields = object(row.unsupported_fields_present, unsupportedCodexFields);
          if (
            ![
              ...shapeFields.map((key) => row[key]),
              ...unsupportedCodexFields.map((key) => fields[key]),
            ].every((value) => typeof value === "boolean")
          ) {
            return;
          }
          if (
            (row.instructions_nonblank === true && row.instructions_string === false) ||
            (row.instructions_string === true && row.instructions_present === false)
          ) {
            return;
          }
          if (
            row.canonical_object === false &&
            [
              ...shapeFields.slice(1).map((key) => row[key]),
              ...unsupportedCodexFields.map((key) => fields[key]),
            ].some(Boolean)
          ) {
            return;
          }
          record =
            JSON.stringify({
              event: "gateway_native_codex_request_shape",
              canonical_object: row.canonical_object,
              instructions_present: row.instructions_present,
              instructions_string: row.instructions_string,
              instructions_nonblank: row.instructions_nonblank,
              unsupported_fields_present: Object.fromEntries(
                unsupportedCodexFields.map((key) => [key, fields[key]]),
              ),
            }) + "\n";
        } else {
          object(
            row,
            ["event", "phase"],
            [
              "http_status",
              "request_ref",
              "rate_limit",
              "reason",
              ...oauthIntentFields,
              "provider_error_category",
              "provider_error_shape",
              "provider_error_parameter",
              "read_error_reason",
              ...transportFields,
              "upstream_media_category",
              "upstream_body_shape",
              "upstream_body_prefix",
            ],
          );
          if (row.event === "gateway_native_oauth_connect_failure") {
            object(row, ["event", "phase"], ["http_status", "reason", ...oauthIntentFields]);
            if (typeof row.phase !== "string" || !oauthPhases.has(row.phase)) {
              return;
            }
            const status = row.http_status;
            if (row.phase === "exchange_http_status") {
              if (
                !Number.isSafeInteger(status) ||
                (status as number) < 100 ||
                (status as number) > 599
              ) {
                return;
              }
            } else if (Object.hasOwn(row, "http_status")) {
              return;
            }
            const reason = row.reason;
            if (
              Object.hasOwn(row, "reason") &&
              (row.phase !== "stage_conflict" ||
                typeof reason !== "string" ||
                !oauthConflictReasons.has(reason))
            ) {
              return;
            }
            let intent: object = {};
            if (oauthIntentFields.some((key) => Object.hasOwn(row, key))) {
              identifier(row.consumer);
              uuid(row.account_ref);
              uuid(row.generation);
              identifier(row.operation_ref);
              intent = {
                consumer: row.consumer,
                account_ref: row.account_ref,
                generation: row.generation,
                operation_ref: row.operation_ref,
              };
            }
            record =
              JSON.stringify({
                event: "gateway_native_oauth_connect_failure",
                phase: row.phase,
                ...(reason === undefined ? {} : { reason }),
                ...(status === undefined ? {} : { http_status: status }),
                ...intent,
              }) + "\n";
          } else {
            object(
              row,
              ["event", "phase"],
              [
                "http_status",
                "request_ref",
                "rate_limit",
                "provider_error_category",
                "provider_error_shape",
                "provider_error_parameter",
                "read_error_reason",
                ...transportFields,
                "upstream_media_category",
                "upstream_body_shape",
                "upstream_body_prefix",
              ],
            );
            if (
              row.event !== "gateway_native_response_failure" ||
              typeof row.phase !== "string" ||
              !phases.has(row.phase)
            ) {
              return;
            }
            if (admissionPhases.has(row.phase)) {
              object(row, ["event", "phase"]);
            }
            const requestRef = row.request_ref;
            if (Object.hasOwn(row, "request_ref")) {
              identifier(requestRef);
            }
            const status = row.http_status;
            if (
              Object.hasOwn(row, "http_status") &&
              (!Number.isSafeInteger(status) ||
                (status as number) < 100 ||
                (status as number) > 599)
            ) {
              return;
            }
            const rateLimit = Object.hasOwn(row, "rate_limit")
              ? rateLimitEvidence(row.rate_limit)
              : undefined;
            if (rateLimit !== undefined && (status !== 429 || row.phase !== "http_status")) {
              return;
            }
            const category = row.provider_error_category;
            if (
              Object.hasOwn(row, "provider_error_category") &&
              (typeof category !== "string" || !providerErrorCategories.has(category))
            ) {
              return;
            }
            const shape = row.provider_error_shape;
            if (
              Object.hasOwn(row, "provider_error_shape") &&
              (typeof shape !== "string" || !providerErrorShapes.has(shape))
            ) {
              return;
            }
            const parameter = row.provider_error_parameter;
            if (
              Object.hasOwn(row, "provider_error_parameter") &&
              (typeof parameter !== "string" || !providerErrorParameters.has(parameter))
            ) {
              return;
            }
            const readReason = row.read_error_reason;
            if (
              Object.hasOwn(row, "read_error_reason") &&
              (row.phase !== "sse_read" ||
                typeof readReason !== "string" ||
                !readErrorReasons.has(readReason))
            ) {
              return;
            }
            const transportReason = row.transport_error_reason;
            const connection = row.upstream_connection;
            // Older native binaries emit the phase alone. New transport facts are
            // one complete closed projection; partial or misplaced facts are dropped.
            const hasTransportFacts = transportFields.some((key) => Object.hasOwn(row, key));
            if (
              hasTransportFacts &&
              (row.phase !== "transport" ||
                !transportRequiredFields.every((key) => Object.hasOwn(row, key)) ||
                typeof transportReason !== "string" ||
                !transportErrorReasons.has(transportReason) ||
                typeof connection !== "string" ||
                !upstreamConnections.has(connection) ||
                typeof row.upstream_request_written !== "boolean" ||
                typeof row.upstream_response_started !== "boolean" ||
                (Object.hasOwn(row, "native_entered") && typeof row.native_entered !== "boolean"))
            ) {
              return;
            }
            const mediaCategory = row.upstream_media_category;
            if (
              Object.hasOwn(row, "upstream_media_category") &&
              (row.phase !== "invalid_content_type" ||
                typeof mediaCategory !== "string" ||
                !upstreamMediaCategories.has(mediaCategory))
            ) {
              return;
            }
            const bodyShape = row.upstream_body_shape;
            if (
              Object.hasOwn(row, "upstream_body_shape") &&
              (row.phase !== "invalid_content_type" ||
                mediaCategory !== "missing" ||
                typeof bodyShape !== "string" ||
                !upstreamBodyShapes.has(bodyShape))
            ) {
              return;
            }
            const bodyPrefix = row.upstream_body_prefix;
            if (
              Object.hasOwn(row, "upstream_body_prefix") &&
              (row.phase !== "invalid_content_type" ||
                mediaCategory !== "missing" ||
                typeof bodyPrefix !== "string" ||
                !upstreamBodyPrefixes.has(bodyPrefix))
            ) {
              return;
            }
            record =
              JSON.stringify({
                event: "gateway_native_response_failure",
                phase: row.phase,
                ...(requestRef === undefined ? {} : { request_ref: requestRef }),
                ...(status === undefined ? {} : { http_status: status }),
                ...(rateLimit === undefined ? {} : { rate_limit: rateLimit }),
                ...(category === undefined ? {} : { provider_error_category: category }),
                ...(shape === undefined ? {} : { provider_error_shape: shape }),
                ...(parameter === undefined ? {} : { provider_error_parameter: parameter }),
                ...(readReason === undefined ? {} : { read_error_reason: readReason }),
                ...(hasTransportFacts
                  ? {
                      transport_error_reason: transportReason,
                      upstream_connection: connection,
                      upstream_request_written: row.upstream_request_written,
                      upstream_response_started: row.upstream_response_started,
                      ...(Object.hasOwn(row, "native_entered")
                        ? { native_entered: row.native_entered }
                        : {}),
                    }
                  : {}),
                ...(mediaCategory === undefined ? {} : { upstream_media_category: mediaCategory }),
                ...(bodyShape === undefined ? {} : { upstream_body_shape: bodyShape }),
                ...(bodyPrefix === undefined ? {} : { upstream_body_prefix: bodyPrefix }),
              }) + "\n";
          }
        }
      }
      // A failed diagnostic sink must not interrupt native execution or framing.
      write(record);
    } catch {
      return;
    }
  };
  return (chunk) => {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start),
        end = newline < 0 ? chunk.length : newline;
      if (!oversized) {
        if (pending.length + end - start > 4096) {
          pending = Buffer.alloc(0);
          oversized = true;
        } else {
          pending = Buffer.concat([pending, chunk.subarray(start, end)]);
        }
      }
      if (newline < 0) {
        return;
      }
      if (!oversized) {
        accept(pending);
      }
      pending = Buffer.alloc(0);
      oversized = false;
      start = newline + 1;
    }
  };
}

/** Attach one long-lived native stderr stream without a cumulative byte limit. */
export function forwardNativeResponseDiagnostics(
  source: { on(event: "data", listener: (chunk: Buffer) => void): unknown },
  destination: {
    readonly writableNeedDrain: boolean;
    readonly destroyed: boolean;
    write(record: string): boolean;
  },
): void {
  const forward = nativeResponseDiagnostics((record) => {
    // Diagnostics are best effort: do not accumulate an unbounded write queue.
    if (!destination.writableNeedDrain && !destination.destroyed) {
      destination.write(record);
    }
  });
  source.on("data", (chunk: Buffer) => {
    forward(chunk);
  });
}
