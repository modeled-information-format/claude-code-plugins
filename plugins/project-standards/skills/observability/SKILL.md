---
name: observability
description: The owner's standard for logging, metrics, tracing, telemetry, and health checks - JSON Lines to standard error, fixed fields, nothing private, off by default, and never routing alerts. Use whenever adding or reviewing logs, print debugging that will stay, metrics, OpenTelemetry, dashboards, health endpoints, alert rules, or anything that sends usage data off the machine.
argument-hint: "<the tool or service to instrument>"
---

# Observability

**A tool emits signals. It never decides who hears about them.** Routing alerts
belongs to whoever runs the platform. Do not add recipients, notification
channels, or code that opens issues, and do not ask the owner who should be
alerted.

## Logs

- JSON Lines, one event per line, to standard error or `--log-file`. Standard
  output belongs to results and protocols.
- `--log-level`, default `info`.
- Each event has a name and a fixed set of fields, such as `at`, `level`,
  `event`, `request_id`, `outcome`, `duration_ms`. No free-text field: that is
  where private text leaks.
- **Never log query text, document text, credentials, or personal data, at any
  level.** Log a problem's `type`, not its `detail`, and where a crash happened,
  not its message.
- Drop events from libraries, whatever the environment says. Some log whole
  requests at trace level.
- Prove it: plant a unique string in a test document, a query, and a
  credential, run at the most verbose level, and assert it appears nowhere.

## Telemetry

- **Off until someone switches it on, and the product works fully without it.**
  Nothing leaves the machine by default.
- Export (OpenTelemetry) and a metrics endpoint are separate switches. Bind the
  endpoint to `127.0.0.1` unless told otherwise.
- Metric names are `<tool>_<thing>_total`, `_seconds`, or `_bytes`. Never put a
  user, tenant, or document in a label.
- Keep exporters out of the default build where the language allows it.

## Services

- `/livez` and `/readyz` need no token and give no reasons; the reasons go to
  the log.
- Refuse to start when a configured log file or port cannot be used. Never move
  to another port. If a signal fails later, drop it and keep serving.

Example alert rules may ship in a separate, optional file. Each names its
runbook and no recipient.

These rules are the owner's recorded design. Few projects have built all of
them yet, so check the target project before assuming a helper exists.
