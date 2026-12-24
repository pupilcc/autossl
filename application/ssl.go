package application

import (
	"autossl/domain/model"
	"autossl/domain/service"
	"autossl/infrastructure/acme"
	"autossl/infrastructure/dooki"
	"autossl/infrastructure/ent"
	"autossl/infrastructure/exception"
	"errors"
	"github.com/labstack/echo/v4"
	"net/http"
)

func bindCertCommand(c echo.Context) (model.CertCommand, error) {
	var certCommand model.CertCommand
	if err := c.Bind(&certCommand); err != nil {
		return certCommand, err
	}
	keyLength, err := acme.ParseKeyLength(certCommand.Algorithm)
	if err != nil {
		return certCommand, echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}
	certCommand.Algorithm = keyLength
	return certCommand, nil
}

func Generate(c echo.Context) error {
	certCommand, err := bindCertCommand(c)
	if err != nil {
		return err
	}

	// Find the certificate by domain
	exist := service.ExistCert(certCommand.Domain)
	if exist {
		err := exception.CertificateExistsErr(certCommand.Domain)
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}

	// Create ssl
	err = service.CreateCert(certCommand.Domain, certCommand.Algorithm)
	if err != nil {
		return certificateIssueError(c, err)
	}

	return c.NoContent(http.StatusOK)
}

func RekeyCert(c echo.Context) error {
	certCommand, err := bindCertCommand(c)
	if err != nil {
		return err
	}
	if err := service.RekeyCert(c.Param("code"), certCommand.Algorithm); err != nil {
		if errors.Is(err, acme.ErrKeyFamilyConflict) {
			return c.JSON(http.StatusConflict, echo.Map{"code": "key_family_conflict", "message": acme.ErrKeyFamilyConflict.Error()})
		}
		if errors.Is(err, service.ErrDookiRekey) {
			return c.JSON(http.StatusBadGateway, echo.Map{"code": "dooki_rekey_sync_failed", "message": service.ErrDookiRekey.Error()})
		}
		return certificateIssueError(c, err)
	}
	return c.NoContent(http.StatusNoContent)
}

func DookiSettings(c echo.Context) error {
	return c.JSON(http.StatusOK, echo.Map{"configured": dooki.Configured()})
}

func SaveDookiToken(c echo.Context) error {
	var settings struct {
		Token string `json:"token"`
	}
	if err := c.Bind(&settings); err != nil {
		return dookiError(c, dooki.ErrInvalidToken)
	}
	if err := dooki.SaveToken(settings.Token); err != nil {
		return dookiError(c, err)
	}
	return c.NoContent(http.StatusNoContent)
}

func RemoveDookiToken(c echo.Context) error {
	if err := dooki.RemoveToken(); err != nil {
		return dookiError(c, err)
	}
	return c.NoContent(http.StatusNoContent)
}

func UploadDooki(c echo.Context) error {
	var upload struct {
		RemoteDomain string `json:"remoteDomain"`
	}
	if err := c.Bind(&upload); err != nil || upload.RemoteDomain == "" {
		return dookiError(c, service.ErrDookiDomain)
	}
	changed, err := service.UploadDooki(c.Request().Context(), c.Param("code"), upload.RemoteDomain)
	if err != nil {
		return dookiError(c, err)
	}
	return c.JSON(http.StatusOK, echo.Map{"changed": changed})
}

func SetDookiAutoSync(c echo.Context) error {
	var settings struct {
		Enabled      *bool  `json:"enabled"`
		RemoteDomain string `json:"remoteDomain"`
	}
	if err := c.Bind(&settings); err != nil || settings.Enabled == nil {
		return echo.NewHTTPError(http.StatusBadRequest, "enabled must be a boolean")
	}
	if settings.RemoteDomain == "" {
		return dookiError(c, service.ErrDookiDomain)
	}
	if err := service.SetDookiAutoSync(c.Request().Context(), c.Param("code"), settings.RemoteDomain, *settings.Enabled); err != nil {
		return dookiError(c, err)
	}
	return c.NoContent(http.StatusNoContent)
}

func dookiError(c echo.Context, err error) error {
	switch {
	case errors.Is(err, service.ErrCertificateBusy):
		return certificateIssueError(c, err)
	case ent.IsNotFound(err):
		return echo.NewHTTPError(http.StatusNotFound, "certificate not found")
	case errors.Is(err, service.ErrDookiDomain):
		return c.JSON(http.StatusBadRequest, echo.Map{"code": "dooki_invalid_domain", "message": err.Error()})
	case errors.Is(err, service.ErrDookiCoverage):
		return c.JSON(http.StatusUnprocessableEntity, echo.Map{"code": "dooki_coverage", "message": err.Error()})
	case errors.Is(err, dooki.ErrInvalidToken):
		return c.JSON(http.StatusBadRequest, echo.Map{"code": "dooki_invalid_token", "message": err.Error()})
	case errors.Is(err, dooki.ErrSettings):
		return c.JSON(http.StatusInternalServerError, echo.Map{"code": "dooki_settings", "message": err.Error()})
	case errors.Is(err, dooki.ErrToken):
		return c.JSON(http.StatusBadGateway, echo.Map{"code": "dooki_token", "message": err.Error()})
	case errors.Is(err, dooki.ErrRateLimited):
		return c.JSON(http.StatusTooManyRequests, echo.Map{"code": "dooki_rate_limit", "message": err.Error()})
	case errors.Is(err, dooki.ErrRejected):
		return c.JSON(http.StatusUnprocessableEntity, echo.Map{"code": "dooki_rejected", "message": err.Error()})
	case errors.Is(err, service.ErrDookiState):
		return c.JSON(http.StatusInternalServerError, echo.Map{"code": "dooki_state", "message": err.Error()})
	case errors.Is(err, service.ErrDookiDisable):
		return c.JSON(http.StatusInternalServerError, echo.Map{"code": "dooki_disable", "message": err.Error()})
	default:
		return echo.NewHTTPError(http.StatusBadGateway, "Dooki upload failed")
	}
}

func certificateIssueError(c echo.Context, err error) error {
	if errors.Is(err, service.ErrCertificateBusy) {
		return c.JSON(http.StatusConflict, echo.Map{"code": "certificate_busy", "message": err.Error()})
	}
	if errors.Is(err, acme.ErrIncorrectTXTRecord) {
		return c.JSON(http.StatusBadRequest, echo.Map{
			"code":    "acme_incorrect_txt_record",
			"message": err.Error(),
		})
	}
	return echo.NewHTTPError(http.StatusBadRequest, err.Error())
}

func ListCert(c echo.Context) error {
	list, err := service.ListCert()
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.JSON(http.StatusOK, list)
}

func DeleteCert(c echo.Context) error {
	code := c.Param("code")

	err := service.DeleteCert(code)
	if errors.Is(err, service.ErrCertificateBusy) {
		return certificateIssueError(c, err)
	}
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.NoContent(http.StatusNoContent)
}

func RotateDownloadCode(c echo.Context) error {
	fileType := c.Param("fileType")
	if fileType != "crt" && fileType != "key" {
		return echo.NewHTTPError(http.StatusBadRequest, "invalid file type")
	}

	if err := service.RotateDownloadCode(c.Param("code"), fileType); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	return c.NoContent(http.StatusNoContent)
}

func Upload(c echo.Context) error {
	certFile, err := c.FormFile("cert")
	if err != nil {
		return err
	}

	keyFile, err := c.FormFile("key")
	if err != nil {
		return err
	}

	domainName := c.FormValue("domain")

	err = service.ImportCert(domainName, certFile, keyFile)
	if err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, err.Error())
	}

	return c.NoContent(http.StatusOK)
}

func Download(c echo.Context) error {
	return download(c, false)
}

func DownloadHead(c echo.Context) error {
	return download(c, true)
}

func download(c echo.Context, head bool) error {
	file, private, err := service.DownloadFile(c.Param("file"))
	if err != nil {
		return echo.NewHTTPError(http.StatusNotFound)
	}
	defer file.Close()
	if private {
		c.Response().Header().Set(echo.HeaderCacheControl, "no-store")
	}
	etag, err := service.Etag(file)
	if err != nil {
		return echo.NewHTTPError(http.StatusNotFound)
	}
	c.Response().Header().Set("ETag", etag)

	if head {
		return c.NoContent(http.StatusOK)
	}
	info, err := file.Stat()
	if err != nil {
		return err
	}
	http.ServeContent(c.Response(), c.Request(), info.Name(), info.ModTime(), file)
	return nil
}
