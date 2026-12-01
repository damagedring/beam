# Install Beam on Windows

Open the deployment's Beam workspace URL in Chrome or Microsoft Edge over HTTPS. Use the browser's install icon or menu to install Beam. It opens in its own window under the same web origin and path. Pin it from Edge's installation options or right-click its icon in the Windows taskbar after opening it and choose **Pin to taskbar**. Installation and pinning are user actions, not managed by Beam.

The browser supplies the app window; there is no separate Windows installer. This does not enable offline launch or file caching, change organization or Drive access, or register a service worker. Use a browser profile and device approved for the workspace.

The app shell links a same-origin manifest with a stable app ID and relative start URL and scope. The 192 and 512 pixel icons and the SVG favicon use the exact home symbol at build time. Serve `manifest.webmanifest` as `application/manifest+json` and the generated PNGs as `image/png`. If an existing browser installation still shows stale branding, refresh the workspace and check that the matching deployment serves the latest manifest before considering a reinstall. Managed-browser policy can restrict installation or taskbar pinning.

- [Chrome installation guidance](https://developer.chrome.com/docs/modern-web-guidance/guides/pwa/install-web-app)
- [Microsoft Edge and the Windows taskbar](https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/ux)
