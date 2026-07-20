# Acceptance Detail Password Media Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add acceptance-detail inline actions, user password change enforcement, and 9-slot acceptance media support.

**Architecture:** Keep point updates on the existing `PUT /api/points/:id` route. Add a focused self-password route under auth. Use existing media stage metadata and export helper, extending only acceptance-stage limits and columns.

**Tech Stack:** Node.js, Express, NeDB, plain HTML/CSS/JS, Node test runner.

## Tasks

1. Add password validation helper tests and backend auth route.
2. Add first-login password flags to user create/update/login/me flows.
3. Replace the map-page role/logout controls with a username dropdown and password modal.
4. Add acceptance detail progress dropdown and acceptance visibility checkbox.
5. Expand acceptance media limits and export columns to 9.
6. Run syntax checks and focused tests.

