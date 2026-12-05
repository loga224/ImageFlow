package com.imageflow.gateway;

import com.imageflow.config.AppProperties;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.regex.Pattern;

/**
 * Serves the prebuilt OHIF viewer (bundled in Orthanc's OHIF plugin) through ImageFlow, same-origin and authenticated.
 * Only static assets are relayed; app-config.js is replaced by ImageFlow's configuration so OHIF talks exclusively to
 * the authorized /dicom-web gateway, with no study list. A non-diagnostic notice is injected into the page.
 */
@RestController
public class OhifController {

    static final Pattern ASSET = Pattern.compile("^/ohif/[A-Za-z0-9._\\-/]{0,200}$");
    static final String CSP =
            "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; "
            + "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; frame-ancestors 'self'; "
            + "base-uri 'self'; object-src 'none'";

    static final String APP_CONFIG = """
            /* ImageFlow OHIF configuration (non-diagnostic demonstration). Data source = ImageFlow's authorized DICOMweb gateway. */
            window.config = {
              routerBasename: '/ohif/',
              extensions: [],
              modes: [],
              showStudyList: false,
              maxNumberOfWebWorkers: 2,
              omitQuotationForMultipartRequest: true,
              showWarningMessageForCrossOrigin: false,
              showCPUFallbackMessage: true,
              showLoadingIndicator: true,
              strictZSpacingForVolumeViewport: true,
              investigationalUseDialog: { option: 'never' },
              maxNumRequests: { interaction: 50, thumbnail: 20, prefetch: 10 },
              httpErrorHandler: error => { console.warn('ImageFlow gateway', error && error.status); },
              dataSources: [{
                friendlyName: 'ImageFlow (authorized gateway)',
                namespace: '@ohif/extension-default.dataSourcesModule.dicomweb',
                sourceName: 'dicomweb',
                configuration: {
                  name: 'imageflow',
                  wadoUriRoot: '/dicom-web', qidoRoot: '/dicom-web', wadoRoot: '/dicom-web',
                  qidoSupportsIncludeField: false, supportsReject: false,
                  imageRendering: 'wadors', thumbnailRendering: 'wadors',
                  enableStudyLazyLoad: true, supportsFuzzyMatching: false, supportsWildcard: false,
                  staticWado: true, singlepart: 'bulkdata,video',
                  acceptHeader: ['multipart/related; type=application/octet-stream; transfer-syntax=*'],
                  bulkDataURI: { enabled: true, relativeResolution: 'studies' }
                }
              }],
              defaultDataSourceName: 'dicomweb',
              // OHIF's supported customization mechanism: no onboarding tour (ImageFlow shows its own short notice instead)
              customizationService: { 'ohif.tours': { $set: [] } }
            };
            /* ImageFlow addition: on phone-width screens collapse the study-browser panel once, so the image viewport gets the width. */
            if (window.innerWidth < 768) {
              (function () {
                var n = 0;
                var t = setInterval(function () {
                  var h = document.querySelector('[data-cy="side-panel-header-left"]');
                  var svg = h && h.querySelector('svg');
                  if (svg) {
                    var el = svg.closest('button,[role=button],div');
                    if (el) el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                    clearInterval(t);
                  } else if (++n > 60) { clearInterval(t); }
                }, 500);
              })();
            }
            """;

    static final String NOTICE = "<div id=\"imageflow-notice\" role=\"note\" style=\"position:fixed;left:50%;bottom:8px;transform:translateX(-50%);z-index:2147483647;"
            + "background:#2A2108;color:#F6D78B;border:1px solid #6b5416;border-radius:6px;padding:4px 10px;font:12px/1.4 system-ui,sans-serif;pointer-events:none\">"
            + "ImageFlow demonstration &middot; synthetic data &middot; NOT for diagnostic use</div>";

    /**
     * Phone-width layout fix for the OHIF header (plugin 1.8 / OHIF v3 markup): the centred toolbar overlapped the logo and
     * the right-hand menu. Below 768 px: hide the logo and right-hand items except settings; the toolbar scrolls horizontally.
     * Desktop and tablet layouts are untouched.
     */
    static final String MOBILE_CSS = "<style id=\"imageflow-mobile\">@media (max-width:767px){"
            + ".bg-secondary-dark.z-20 [data-cy=\"return-to-work-list\"]{display:none!important}"
            + ".bg-secondary-dark.z-20 .absolute.right-0>*:not(:last-child){display:none!important}"
            + ".bg-secondary-dark.z-20 .absolute.left-1\\/2{left:4px!important;right:36px!important;transform:translateY(-50%)!important;"
            + "overflow-x:auto;overflow-y:hidden;scrollbar-width:none;-webkit-overflow-scrolling:touch}"
            + ".bg-secondary-dark.z-20 .absolute.left-1\\/2::-webkit-scrollbar{display:none}"
            + ".bg-secondary-dark.z-20 .absolute.left-1\\/2>div{justify-content:flex-start!important;width:max-content}"
            // keep OHIF's bottom overlays (W/L, slice) readable: small notice in the top-right corner of the viewport area
            + "#imageflow-notice{top:56px!important;bottom:auto!important;left:auto!important;right:44px!important;transform:none!important;"
            + "font-size:10px!important;padding:2px 6px!important;max-width:45%}"
            + "}</style>";

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final String orthancBase;
    private final String authHeader;

    public OhifController(AppProperties props) {
        this.orthancBase = props.orthanc().url().replaceAll("/$", "");
        this.authHeader = "Basic " + Base64.getEncoder().encodeToString((props.orthanc().username() + ":" + props.orthanc().password()).getBytes(StandardCharsets.UTF_8));
    }

    @GetMapping("/ohif/app-config.js")
    public void appConfig(HttpServletResponse res) throws IOException {
        res.setContentType("text/javascript;charset=UTF-8");
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Content-Security-Policy", CSP);
        res.getWriter().write(APP_CONFIG);
    }

    @GetMapping({"/ohif", "/ohif/**"})
    public void asset(HttpServletRequest req, HttpServletResponse res) throws IOException {
        String path = req.getRequestURI();
        if (path.equals("/ohif")) path = "/ohif/";
        if (!ASSET.matcher(path).matches() || path.contains("..") || path.contains("//")) { DicomWebGateway.deny(res, 404, "Not found"); return; }
        String last = path.substring(path.lastIndexOf('/') + 1);
        boolean spaRoute = !last.contains(".");                 // /ohif/, /ohif/viewer, ... -> index.html (OHIF client-side routes)
        String upstream = spaRoute ? "/ohif/" : path;
        HttpResponse<InputStream> up;
        try {
            up = http.send(HttpRequest.newBuilder(URI.create(orthancBase + upstream)).timeout(Duration.ofSeconds(30)).header("Authorization", authHeader).GET().build(),
                    HttpResponse.BodyHandlers.ofInputStream());
        } catch (IOException e) { DicomWebGateway.deny(res, 502, "Viewer unavailable"); return; }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); DicomWebGateway.deny(res, 503, "Interrupted"); return; }
        try (InputStream in = up.body()) {
            if (up.statusCode() != 200) { in.transferTo(java.io.OutputStream.nullOutputStream()); DicomWebGateway.deny(res, 404, "Not found"); return; }
            String ct = up.headers().firstValue("Content-Type").orElse("application/octet-stream");
            res.setContentType(ct);
            res.setHeader("Content-Security-Policy", CSP);
            res.setHeader("X-Frame-Options", "SAMEORIGIN");
            if (spaRoute) {
                String html = new String(in.readAllBytes(), StandardCharsets.UTF_8).replace("<div id=\"root\"></div>", NOTICE + "<div id=\"root\"></div>")
                        .replace("</head>", MOBILE_CSS + "</head>");
                res.setHeader("Cache-Control", "no-store");
                res.getWriter().write(html);
            } else {
                res.setHeader("Cache-Control", "private, max-age=86400");
                up.headers().firstValueAsLong("Content-Length").ifPresent(res::setContentLengthLong);
                in.transferTo(res.getOutputStream());
            }
        }
    }
}
