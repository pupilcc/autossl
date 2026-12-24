# AutoSSL

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Go and Echo API with a React, React Router, Vite, shadcn/ui, Tailwind CSS, and Lucide web console. The web server acts as a BFF and is packaged with the Go service in one container.

## Users

The primary user is the administrator who issues and removes domain certificates and copies distribution links for deployment scripts.

## Product Purpose

AutoSSL centralizes SSL certificate issuance and exposes stable certificate and private-key URLs for automated distribution.

## Positioning

Certificate issuance, storage, and renewal remain in the Go service while the console is the only public entry point for human operations and script-facing downloads.

## Operating Context

Administrators sign in, inspect the certificate list, issue a certificate for a base domain, copy certificate or private-key URLs, and delete certificates. Deployment uses one container.

## Capabilities and Constraints

- Browser requests for administrative operations terminate at the web server; the web server calls the Go API.
- Certificate and private-key downloads terminate at the web server and use independently rotatable random URLs.
- After login, the console sidebar links to Certificate management (`/`) and Cloud sync (`/cloud-sync`). On smaller screens, the same links appear under Menu.
- Certificate URLs are displayed for copying. The console does not provide download buttons.
- The Go service and Node web service ship in the same container.

## Evidence on Hand

The repository contains the working Go API, ACME integration, SQLite repository, JWT login, and certificate distribution routes. No separate brand assets or commercial claims are supplied.

## Product Principles

- Keep certificate operations explicit and easy to verify.
- Keep backend credentials and tokens out of browser JavaScript.
- Keep script-facing URLs stable until an administrator explicitly rotates them.
- Prefer a compact operational interface over dashboard decoration.

## Accessibility & Inclusion

The console must support keyboard operation, visible focus, labeled controls, readable contrast, and reduced motion preferences.
