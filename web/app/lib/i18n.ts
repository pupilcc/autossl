export const messages = {
  en: {
    root: {
      pageLoadFailed: "The page could not be loaded. Please try again later.",
      notFound: "The requested page was not found.",
      problem: "Something went wrong",
      backToConsole: "Back to console",
    },
    login: {
      metaTitle: "Sign in · AutoSSL",
      subtitle: "Certificate console",
      username: "Username",
      password: "Password",
      showPassword: "Show password",
      hidePassword: "Hide password",
      missingCredentials: "Enter your username and password.",
      invalidCredentials: "The username or password is incorrect.",
      serviceUnavailable: "The service is unavailable. Please try again later.",
      signingIn: "Signing in",
      signIn: "Sign in",
    },
    certificates: {
      metaTitle: "Certificate console · AutoSSL",
      loadFailed: "The certificate list could not be loaded.",
      invalidDomain: "Enter a valid base domain, such as example.com.",
      created: (domain: string) => `Certificate for ${domain} was created.`,
      invalidCertificate: "The certificate identifier is invalid.",
      deleted: "Certificate deleted.",
      rotated: (label: string) => `${label} rotated.`,
      unknownAction: "Unknown action.",
      operationFailed: "The operation failed. Please try again later.",
      incorrectTxtRecord:
        "DNS validation returned an incorrect TXT record. Remove conflicting or stale _acme-challenge TXT records. If the domain uses Cloudflare, confirm another edge certificate is available, disable Universal SSL, wait for DNS caches to expire, and try again.",
      issueTitle: "01 / Issue certificate",
      dnsVerification: "DNS-01 validation",
      baseDomain: "Base domain",
      domainValidation: "Enter a base domain, such as example.com",
      domainHint: "Do not include a protocol or * prefix.",
      issuing: "Issuing",
      issue: "Issue certificate",
      coverage: "Coverage",
      rootAndWildcard: "Root domain + wildcard",
      keyAlgorithm: "Key algorithm",
      invalidAlgorithm: "Choose a supported key algorithm.",
      copySuccess: (label: string) => `${label} copied.`,
      copyFailed: "Copy failed. Allow clipboard access and try again.",
      copy: (label: string) => `Copy ${label}`,
      notConfigured: (label: string) => `${label} not configured`,
      unknownAlgorithm: "Unknown",
      rekey: "Replace key",
      rekeyTitle: (domain: string) => `Replace the private key for ${domain}?`,
      rekeyDescription: "AutoSSL will generate a new ECDSA P-384 key and reissue the certificate for the same domains. The existing download URLs will serve the new pair.",
      rekeyConfirm: "Replace key and reissue",
      rekeying: "Reissuing…",
      rekeyed: "Private key replaced and certificate reissued.",
      dookiUpload: "Upload to Dooki",
      dookiAutoSync: "Dooki auto-sync",
      dookiEnableTitle: (domain: string) => `Enable Dooki auto-sync for ${domain}?`,
      dookiDisableTitle: (domain: string) => `Turn off Dooki auto-sync for ${domain}?`,
      dookiEnableDescription: "AutoSSL will upload the certificate chain and private key now. This may replace the current certificate in Dooki. After a successful upload, AutoSSL will sync renewals and key replacements for this domain.",
      dookiDisableDescription: "AutoSSL will stop uploading renewals and key replacements for this domain. The current certificate in Dooki will remain in place.",
      dookiEnable: "Upload and enable sync",
      dookiDisable: "Turn off auto-sync",
      dookiEnabled: "Certificate uploaded. Dooki auto-sync is on for this domain.",
      dookiDisabled: "Dooki auto-sync is off for this domain.",
      dookiUploading: "Uploading…",
      dookiTitle: (domain: string) => `Upload the certificate for ${domain} to Dooki CDN?`,
      dookiDescription: "AutoSSL will send the full certificate chain and private key to Dooki. This may replace the existing certificate. The auto-sync setting will stay unchanged.",
      dookiConfirm: "Upload now",
      dookiUploaded: "Certificate uploaded to Dooki.",
      dookiUnchanged: "Dooki already has this certificate.",
      dookiErrors: {
        dooki_token: "Check DOOKI_API_TOKEN, its ssl:write permission and access to this domain.",
        dooki_rate_limit: "Dooki’s upload limit was reached. Try again later.",
        dooki_rejected: "Check the certificate and private key, the Dooki domain and the hosts covered by the certificate.",
        dooki_state: "Dooki accepted the upload, but AutoSSL could not save the sync state. Check the certificate directory permissions and try again.",
        dooki_disable: "Could not turn off Dooki auto-sync. Check the certificate directory permissions.",
        dooki_rekey_sync_failed: "The key was replaced and the certificate reissued, but Dooki sync failed. Retry the upload without replacing the key again.",
      },
      busy: "Another certificate operation is in progress. Try again when it finishes.",
      delete: "Delete",
      deleteTitle: (domain: string) => `Delete ${domain}?`,
      deleteDescription:
        "The certificate record and its files will be deleted. This cannot be undone.",
      cancel: "Cancel",
      confirmDelete: "Delete certificate",
      rotate: "Rotate",
      rotateLabel: (label: string) => `Rotate ${label}`,
      rotateTitle: (label: string, domain: string) => `Rotate ${label} for ${domain}?`,
      rotateDescription: (label: string) =>
        `The existing ${label} will stop working immediately.`,
      confirmRotate: "Rotate URL",
      brandLine: "CERTIFICATE CONTROL",
      apiOnline: "API ONLINE",
      logout: "Sign out",
      logoutShort: "Exit",
      infrastructure: "/ INFRASTRUCTURE",
      resources: "Certificate resources",
      description: "Issue, renew, and distribute root-domain and wildcard certificates.",
      domainCount: (count: number) => (count === 1 ? "domain" : "domains"),
      hosted: "hosted",
      listTitle: "02 / Certificate resources",
      total: "TOTAL",
      empty: "No certificate resources",
      validation: "Validation",
      algorithm: "Algorithm",
      certificateUrl: "certificate URL",
      privateKeyUrl: "private key URL",
    },
  },
  "zh-CN": {
    root: {
      pageLoadFailed: "页面暂时无法加载，请稍后重试。",
      notFound: "未找到请求的页面。",
      problem: "出现问题",
      backToConsole: "返回控制台",
    },
    login: {
      metaTitle: "登录 · AutoSSL",
      subtitle: "证书控制台",
      username: "用户名",
      password: "密码",
      showPassword: "显示密码",
      hidePassword: "隐藏密码",
      missingCredentials: "请输入用户名和密码。",
      invalidCredentials: "用户名或密码不正确。",
      serviceUnavailable: "暂时无法连接服务，请稍后重试。",
      signingIn: "正在登录",
      signIn: "登录",
    },
    certificates: {
      metaTitle: "证书控制台 · AutoSSL",
      loadFailed: "证书列表加载失败。",
      invalidDomain: "请输入有效的基础域名，例如 example.com。",
      created: (domain: string) => `${domain} 的证书已创建。`,
      invalidCertificate: "证书标识无效。",
      deleted: "证书已删除。",
      rotated: (label: string) => `${label}已轮换。`,
      unknownAction: "未知操作。",
      operationFailed: "操作失败，请稍后重试。",
      incorrectTxtRecord:
        "DNS 验证返回了错误的 TXT 记录。请删除冲突或过期的 _acme-challenge TXT 记录；如使用 Cloudflare，请确认已有其他边缘证书后关闭 Universal SSL，等待 DNS 缓存过期再重试。",
      issueTitle: "01 / 签发证书",
      dnsVerification: "DNS-01 验证",
      baseDomain: "基础域名",
      domainValidation: "请输入基础域名，例如 example.com",
      domainHint: "无需填写协议或 * 前缀。",
      issuing: "正在签发",
      issue: "签发证书",
      coverage: "覆盖范围",
      rootAndWildcard: "根域名 + 通配符",
      keyAlgorithm: "密钥算法",
      invalidAlgorithm: "请选择支持的密钥算法。",
      copySuccess: (label: string) => `${label}已复制。`,
      copyFailed: "复制失败，请允许浏览器访问剪贴板后重试。",
      copy: (label: string) => `复制${label}`,
      notConfigured: (label: string) => `${label}未配置`,
      unknownAlgorithm: "未知",
      rekey: "更换密钥",
      rekeyTitle: (domain: string) => `更换 ${domain} 的私钥？`,
      rekeyDescription: "AutoSSL 将生成新的 ECDSA P-384 私钥，并为原有域名重新签发证书。原下载链接将提供配套的新证书和私钥。",
      rekeyConfirm: "更换密钥并重签",
      rekeying: "正在重签…",
      rekeyed: "已更换私钥并重新签发证书。",
      dookiUpload: "上传到 Dooki",
      dookiAutoSync: "Dooki 自动同步",
      dookiEnableTitle: (domain: string) => `为 ${domain} 开启 Dooki 自动同步？`,
      dookiDisableTitle: (domain: string) => `关闭 ${domain} 的 Dooki 自动同步？`,
      dookiEnableDescription: "AutoSSL 会立即上传完整证书链和私钥，可能覆盖 Dooki 上已有的证书。上传成功后，此域名续期或更换密钥时会自动同步。",
      dookiDisableDescription: "此域名续期或更换密钥后，AutoSSL 将停止自动上传。Dooki 上已有的证书会保留。",
      dookiEnable: "上传并开启自动同步",
      dookiDisable: "关闭自动同步",
      dookiEnabled: "证书已上传，此域名已开启 Dooki 自动同步。",
      dookiDisabled: "此域名已关闭 Dooki 自动同步。",
      dookiUploading: "正在上传…",
      dookiTitle: (domain: string) => `将 ${domain} 的证书上传到 Dooki CDN？`,
      dookiDescription: "AutoSSL 会将完整证书链和私钥发送给 Dooki，可能覆盖已有证书。本次上传不会改变自动同步设置。",
      dookiConfirm: "立即上传",
      dookiUploaded: "证书已上传到 Dooki。",
      dookiUnchanged: "Dooki 上的证书已是最新。",
      dookiErrors: {
        dooki_token: "请检查 DOOKI_API_TOKEN 是否有效，并确认它有 ssl:write 权限且已获该域名授权。",
        dooki_rate_limit: "已达到 Dooki 上传频率限制，请稍后重试。",
        dooki_rejected: "请检查证书与私钥是否匹配、Dooki 主域名是否正确，以及证书是否覆盖目标站点。",
        dooki_state: "Dooki 已接收证书，但 AutoSSL 无法保存同步状态。请检查证书目录的写入权限后重试。",
        dooki_disable: "无法关闭 Dooki 自动同步，请检查证书目录的写入权限。",
        dooki_rekey_sync_failed: "已更换密钥并重签证书，但同步到 Dooki 失败。请重新上传，无需再次更换密钥。",
      },
      busy: "该证书正在处理中，请在操作完成后重试。",
      delete: "删除",
      deleteTitle: (domain: string) => `删除 ${domain}？`,
      deleteDescription: "证书记录及对应文件将被删除，此操作无法撤销。",
      cancel: "取消",
      confirmDelete: "确认删除",
      rotate: "轮换",
      rotateLabel: (label: string) => `轮换${label}`,
      rotateTitle: (label: string, domain: string) => `轮换 ${domain} 的${label}？`,
      rotateDescription: (label: string) => `现有${label}将立即失效。`,
      confirmRotate: "确认轮换",
      brandLine: "证书控制",
      apiOnline: "API 在线",
      logout: "退出登录",
      logoutShort: "退出",
      infrastructure: "/ 基础设施",
      resources: "证书资源",
      description: "签发、续期并分发根域名与通配符证书。",
      domainCount: () => "个域名",
      hosted: "正在托管",
      listTitle: "02 / 证书资源",
      total: "共",
      empty: "暂无证书资源",
      validation: "验证",
      algorithm: "算法",
      certificateUrl: "证书地址",
      privateKeyUrl: "私钥地址",
    },
  },
} as const;

export type Locale = keyof typeof messages;

const LOCALE_COOKIE = "autossl_locale";

function parseLocale(value: string | null | undefined): Locale | null {
  return value === "en" || value === "zh-CN" ? value : null;
}

export function getRequestedLocale(request: Request) {
  return parseLocale(new URL(request.url).searchParams.get("lang"));
}

export function getLocale(request: Request): Locale {
  const requestedLocale = getRequestedLocale(request);
  if (requestedLocale) return requestedLocale;

  const cookieLocale = request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim().split("=", 2))
    .find(([name]) => name === LOCALE_COOKIE)?.[1];
  const savedLocale = parseLocale(cookieLocale);
  if (savedLocale) return savedLocale;

  const language = request.headers
    .get("accept-language")
    ?.split(",", 1)[0]
    .trim()
    .toLowerCase();
  return language?.startsWith("zh") ? "zh-CN" : "en";
}

export function createLocaleCookie(request: Request, locale: Locale) {
  const protocol = request.headers.get("X-Forwarded-Proto") ?? new URL(request.url).protocol;
  const secure = protocol.replace(":", "") === "https" ? "; Secure" : "";
  return `${LOCALE_COOKIE}=${locale}; Path=/; SameSite=Lax; Max-Age=31536000${secure}`;
}
