# Security policy

## Supported scope

Security updates apply to the latest commit on the `main` branch.

## Reporting a vulnerability

Do not open a public issue containing credentials, private API URLs, wallet
material, personal data, or exploit details. Use GitHub's private vulnerability
reporting feature for this repository instead.

If private reporting is unavailable, open a public issue containing only a
request for a private contact channel. Do not include the vulnerability itself.

## Deployment boundary

This repository contains a browser dashboard, not an authentication layer.
The dashboard can perform state-changing operations when connected to a
compatible API. Keep that API on loopback, behind a VPN, or behind an
authenticated same-origin gateway.

Never expose an unauthenticated trading API to the public internet. Never put
API keys, wallet keys, seed phrases, tokens, or passwords in a `VITE_*`
variable: Vite embeds those values into the browser bundle.
