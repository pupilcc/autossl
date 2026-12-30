import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  index("routes/certificates.tsx"),
  route("cloud-sync", "routes/certificates.tsx", { id: "routes/cloud-sync" }),
  route("login", "routes/login.tsx"),
  route("issue", "routes/issue.ts"),
  route("dl/:file", "routes/download.ts"),
  route("health", "routes/health.ts"),
] satisfies RouteConfig;
