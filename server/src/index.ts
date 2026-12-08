import http from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { initHardwareGpsBridge } from "./services/hardwareGpsBridge.js";
import { initSocketIO } from "./sockets/index.js";

const app = createApp();
const httpServer = http.createServer(app);
initSocketIO(httpServer);

httpServer.listen(env.port, () => {
  console.log(`[OptiBus Server] listening on http://localhost:${env.port}`);
  initHardwareGpsBridge();
});
