# Platinum Courier UI polish

This package is based on the complete project ZIP supplied on 6 December 2026.

## What changed
- Preserved the existing SidebarRail implementation and navigation behaviour.
- Restyled the existing Header as an inset, floating glass top bar with softer borders, elevation and improved breadcrumb hierarchy.
- Added a shared warm-paper / sage / olive visual layer to the workspace.
- Applied reusable visual markers to shared Card, MetricCard, DataTable and Input components so the changes carry through all views that use them.
- Kept existing page/view logic, API handlers, authentication and role permissions unchanged.
- Kept the Tailwind v4 PostCSS configuration and server-capable Next.js configuration from the supplied project.
- Made the light theme fallback and browser theme color consistent with the warm light shell.

## Apply
1. Back up your current project.
2. Extract this ZIP into the project root, preserving the `src/` folder structure and root config files.
3. From the project root run `npm ci`.
4. Run `npm run dev`.

## Verification
This is a source-level UI pass. It has not been run in the user's local Windows environment, so verify the build and check the views there. If any page has bespoke hard-coded styling outside the shared components, send a screenshot and that view can receive a targeted follow-up pass.
