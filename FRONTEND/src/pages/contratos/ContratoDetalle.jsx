
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../../lib/api";
import {
  Button,
  Card,
  CardContent,
  Stack,
  Typography,
  Divider,
  CircularProgress,
  Chip,
} from "@mui/material";
import { useAuth } from "../../hooks/useAuth";
import { toast } from "sonner";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DownloadIcon from "@mui/icons-material/Download";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";

function formatearFecha(fecha) {
  if (!fecha) return "—";

  const coincidencia = String(fecha).match(
    /^(\d{4})-(\d{2})-(\d{2})/
  );

  if (coincidencia) {
    return `${coincidencia[3]}/${coincidencia[2]}/${coincidencia[1]}`;
  }

  return new Date(fecha).toLocaleDateString("es-CL");
}

function formatearTamano(bytes) {
  const tamano = Number(bytes);

  if (!Number.isFinite(tamano)) return "Tamaño desconocido";

  if (tamano >= 1024 * 1024) {
    return `${(tamano / (1024 * 1024)).toFixed(2)} MB`;
  }

  if (tamano >= 1024) {
    return `${(tamano / 1024).toFixed(1)} KB`;
  }

  return `${tamano} bytes`;
}

export default function ContratoDetalle() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { role } = useAuth();

  const [item, setItem] = useState(null);
  const [documentos, setDocumentos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);

  const esAdministrador = role === "administrador";

  const cargarDatos = useCallback(async () => {
    setLoading(true);

    try {
      const [contratoResponse, documentosResponse] = await Promise.all([
        api.get(`/contratos/${id}`),
        api.get(`/contratos/${id}/documents`),
      ]);

      setItem(contratoResponse.data);
      setDocumentos(
        Array.isArray(documentosResponse.data)
          ? documentosResponse.data
          : []
      );
    } catch (error) {
      console.error("Error al cargar contrato:", error);
      toast.error("No se pudo cargar la información del contrato.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  // Descargar un documento individual
  const descargarDocumento = async (documento) => {
    setDownloadingId(documento.id);

    try {
      const { data } = await api.get(
        `/contratos/${id}/documents/${documento.id}/download`,
        {
          responseType: "blob",
        }
      );

      const blob = new Blob([data], {
        type: documento.mime_type || "application/octet-stream",
      });

      const url = window.URL.createObjectURL(blob);
      const enlace = document.createElement("a");

      enlace.href = url;
      enlace.download =
        documento.nombre_archivo || `documento-${documento.id}`;

      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();

      window.setTimeout(() => {
        window.URL.revokeObjectURL(url);
      }, 1000);

      toast.success("Documento descargado correctamente.");
    } catch (error) {
      console.error("Error al descargar documento:", error);
      toast.error("No se pudo descargar el documento.");
    } finally {
      setDownloadingId(null);
    }
  };

  // Eliminar un documento individual
  const eliminarDocumento = async (documento) => {
    if (!esAdministrador) return;

    const confirmar = window.confirm(
      `¿Estás seguro de eliminar el documento "${documento.nombre_archivo}"?`
    );

    if (!confirmar) return;

    setDeletingId(documento.id);

    try {
      await api.delete(
        `/contratos/${id}/documents/${documento.id}`
      );

      setDocumentos((actuales) =>
        actuales.filter((doc) => doc.id !== documento.id)
      );

      toast.success("Documento eliminado correctamente.");
    } catch (error) {
      console.error("Error al eliminar documento:", error);
      toast.error("No se pudo eliminar el documento.");
    } finally {
      setDeletingId(null);
    }
  };

  // Eliminar el contrato completo
  const eliminarContrato = async () => {
    if (!esAdministrador) return;

    const confirmar = window.confirm(
      "¿Estás seguro de eliminar este contrato y todos sus documentos?"
    );

    if (!confirmar) return;

    try {
      await api.delete(`/contratos/${id}`);

      toast.success("Contrato eliminado correctamente.");
      navigate("/contratos");
    } catch (error) {
      console.error("Error al eliminar contrato:", error);
      toast.error("No se pudo eliminar el contrato.");
    }
  };

  if (loading) {
    return (
      <Stack alignItems="center" justifyContent="center" sx={{ p: 6 }}>
        <CircularProgress />
        <Typography sx={{ mt: 2 }} color="text.secondary">
          Cargando contrato...
        </Typography>
      </Stack>
    );
  }

  if (!item) {
    return (
      <Card>
        <CardContent>
          <Typography variant="h6">
            No se encontró el contrato.
          </Typography>

          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate("/contratos")}
            sx={{ mt: 2 }}
          >
            Volver a contratos
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent sx={{ p: 3 }}>
        <Stack spacing={3}>
          <Stack
            direction="row"
            justifyContent="space-between"
            alignItems="center"
            flexWrap="wrap"
            gap={2}
          >
            <Typography variant="h5" fontWeight={600}>
              Detalle del contrato
            </Typography>

            <Button
              startIcon={<ArrowBackIcon />}
              onClick={() => navigate("/contratos")}
            >
              Volver
            </Button>
          </Stack>

          <Divider />

          <Stack spacing={1}>
            <Typography variant="h6" fontWeight={600}>
              {item.titulo}
            </Typography>

            <Typography color="text.secondary">
              Cliente: {item.cliente_id}
            </Typography>

            <Typography color="text.secondary">
              Fecha de inicio: {formatearFecha(item.fecha_inicio)}
            </Typography>

            <Typography color="text.secondary">
              Fecha de término: {formatearFecha(item.fecha_fin)}
            </Typography>

            {item.descripcion && (
              <Typography sx={{ mt: 1 }}>
                Descripción: {item.descripcion}
              </Typography>
            )}
          </Stack>

          <Divider />

          <Stack spacing={2}>
            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
              flexWrap="wrap"
              gap={1}
            >
              <Typography variant="h6" fontWeight={600}>
                Documentos adjuntos
              </Typography>

              <Chip
                label={`${documentos.length} documento(s)`}
                color="primary"
                variant="outlined"
              />
            </Stack>

            {documentos.length === 0 ? (
              <Typography color="text.secondary">
                Este contrato todavía no tiene documentos adjuntos.
              </Typography>
            ) : (
              <Stack spacing={1}>
                {documentos.map((documento) => (
                  <Stack
                    key={documento.id}
                    direction={{ xs: "column", sm: "row" }}
                    alignItems={{ xs: "stretch", sm: "center" }}
                    justifyContent="space-between"
                    spacing={2}
                    sx={{
                      p: 2,
                      border: "1px solid",
                      borderColor: "divider",
                      borderRadius: 2,
                    }}
                  >
                    <Stack
                      direction="row"
                      alignItems="center"
                      spacing={1.5}
                      sx={{ minWidth: 0, flex: 1 }}
                    >
                      <InsertDriveFileIcon
                        color="action"
                        fontSize="large"
                      />

                      <Stack sx={{ minWidth: 0 }}>
                        <Typography
                          fontWeight={600}
                          sx={{ overflowWrap: "anywhere" }}
                        >
                          {documento.nombre_archivo}
                        </Typography>

                        <Typography
                          variant="caption"
                          color="text.secondary"
                        >
                          {documento.mime_type} ·{" "}
                          {formatearTamano(documento.tamano_bytes)}
                        </Typography>

                        <Typography
                          variant="caption"
                          color="text.secondary"
                        >
                          Subido:{" "}
                          {formatearFecha(documento.created_at)}
                        </Typography>
                      </Stack>
                    </Stack>

                    <Stack
                      direction="row"
                      spacing={1}
                      flexWrap="wrap"
                    >
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<DownloadIcon />}
                        disabled={downloadingId === documento.id}
                        onClick={() => descargarDocumento(documento)}
                      >
                        {downloadingId === documento.id
                          ? "Descargando..."
                          : "Descargar"}
                      </Button>

                      {esAdministrador && (
                        <Button
                          size="small"
                          color="error"
                          variant="outlined"
                          startIcon={<DeleteOutlineIcon />}
                          disabled={deletingId === documento.id}
                          onClick={() => eliminarDocumento(documento)}
                        >
                          {deletingId === documento.id
                            ? "Eliminando..."
                            : "Eliminar"}
                        </Button>
                      )}
                    </Stack>
                  </Stack>
                ))}
              </Stack>
            )}
          </Stack>

          {esAdministrador && (
            <>
              <Divider />

              <Button
                color="error"
                variant="contained"
                startIcon={<DeleteOutlineIcon />}
                onClick={eliminarContrato}
                sx={{ alignSelf: "flex-start" }}
              >
                Eliminar contrato completo
              </Button>
            </>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
