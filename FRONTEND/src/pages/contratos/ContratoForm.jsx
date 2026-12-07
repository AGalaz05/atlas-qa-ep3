
import { useState, useEffect } from "react";
import {
  Button,
  Card,
  CardContent,
  Stack,
  TextField,
  Typography,
  Divider,
  MenuItem,
  List,
  ListItem,
  ListItemText,
  IconButton,
} from "@mui/material";
import DescriptionIcon from "@mui/icons-material/Description";
import EditIcon from "@mui/icons-material/Edit";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import { api } from "../../lib/api";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

const MAX_DOCUMENTOS = 10;
const MAX_TAMANO = 5 * 1024 * 1024;
const FORMATOS = [".pdf", ".doc", ".jpg", ".jpeg", ".png"];

const formatoTamano = (bytes) => {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
};

export default function ContratoForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [inputKey, setInputKey] = useState(0);

  const [form, setForm] = useState({
    cliente_id: "",
    titulo: "",
    fecha_inicio: "",
    fecha_fin: "",
    descripcion: "",
  });

  const [clientes, setClientes] = useState([]);
  const [documentos, setDocumentos] = useState([]);
  const [files, setFiles] = useState([]);

  // Cargar clientes
  useEffect(() => {
    const cargarClientes = async () => {
      try {
        const { data } = await api.get("/clientes");
        setClientes(data || []);
      } catch {
        toast.error("Error al cargar clientes");
      }
    };

    cargarClientes();
  }, []);

  // Cargar contrato y documentos existentes
  useEffect(() => {
    if (!isEdit) return;

    let activo = true;

    const cargarDatos = async () => {
      try {
        const { data } = await api.get(`/contratos/${id}`);

        if (activo) {
          setForm({
            cliente_id: data.cliente_id
              ? String(data.cliente_id)
              : "",
            titulo: data.titulo || "",
            fecha_inicio: data.fecha_inicio || "",
            fecha_fin: data.fecha_fin || "",
            descripcion: data.descripcion || "",
          });
        }
      } catch {
        if (activo) toast.error("Error al cargar contrato");
      }

      try {
        const { data } = await api.get(
          `/contratos/${id}/documents`
        );

        if (activo) {
          setDocumentos(Array.isArray(data) ? data : []);
        }
      } catch {
        if (activo) {
          toast.error("Error al cargar documentos");
        }
      }
    };

    cargarDatos();

    return () => {
      activo = false;
    };
  }, [id, isEdit]);

  // Seleccionar varios documentos
  const handleFilesChange = (e) => {
    const seleccionados = Array.from(e.target.files || []);

    if (documentos.length + seleccionados.length > MAX_DOCUMENTOS) {
      toast.error(`El máximo es ${MAX_DOCUMENTOS} documentos por contrato`);
      setInputKey((v) => v + 1);
      return;
    }

    const archivoGrande = seleccionados.find(
      (file) => file.size > MAX_TAMANO
    );

    if (archivoGrande) {
      toast.error(`${archivoGrande.name} supera el límite de 5 MB`);
      setInputKey((v) => v + 1);
      return;
    }

    const archivoInvalido = seleccionados.find((file) => {
      const extension = `.${file.name.split(".").pop().toLowerCase()}`;
      return !FORMATOS.includes(extension);
    });

    if (archivoInvalido) {
      toast.error("Formato no permitido. Usa PDF, DOC, JPG o PNG.");
      setInputKey((v) => v + 1);
      return;
    }

    setFiles(seleccionados);
  };

  const quitarArchivo = (index) => {
    setFiles((actuales) =>
      actuales.filter((_, i) => i !== index)
    );
    setInputKey((v) => v + 1);
  };

  // Guardar contrato
  const onSubmit = async () => {
    if (
      !form.cliente_id ||
      !form.titulo.trim() ||
      !form.fecha_inicio ||
      !form.fecha_fin
    ) {
      toast.error("Por favor completa los campos requeridos");
      return;
    }

    if (documentos.length + files.length > MAX_DOCUMENTOS) {
      toast.error("Se permiten máximo 10 documentos por contrato");
      return;
    }

    setLoading(true);

    try {
      const formData = new FormData();

      Object.entries(form).forEach(([key, value]) => {
        formData.append(key, value ?? "");
      });

      files.forEach((file) => {
        formData.append("files", file);
      });

      if (isEdit) {
        await api.put(`/contratos/${id}`, formData);
        toast.success(
          files.length
            ? `Contrato actualizado y ${files.length} documento(s) agregado(s)`
            : "Contrato actualizado"
        );
      } else {
        await api.post("/contratos", formData);
        toast.success("Contrato creado correctamente");
      }

      navigate("/contratos");
    } catch {
      // El interceptor de Axios muestra los errores.
    } finally {
      setLoading(false);
    }
  };

  return (
    <Stack spacing={3}>
      {isEdit && (
        <div className="flex flex-row gap-4">
          <DescriptionIcon
            className="text-primary"
            sx={{ fontSize: 40 }}
          />

          <div className="flex flex-col pt-1">
            <Typography variant="h5" color="primary">
              Editar Contrato
            </Typography>

            <Typography variant="body" className="!pt-1 !mt-0 text-gray-800">
              Actualiza la información y agrega documentos al contrato.
            </Typography>
          </div>
        </div>
      )}

      <Card sx={{ boxShadow: "0 2px 0px rgba(0,0,0,0.1)" }}>
        <CardContent className="!p-6">
          <div className="py-2">
            <Typography variant="h6" sx={{ fontWeight: 600 }}>
              {isEdit ? "Editar contrato" : "Crear nuevo contrato"}
            </Typography>

            <Typography variant="body" color="text.secondary">
              {isEdit
                ? "Actualiza los datos del contrato en el sistema."
                : "Ingresa los datos del nuevo contrato."}
            </Typography>
          </div>

          <Divider sx={{ mb: 3, mt: 2 }} />

          <Stack spacing={3}>
            <Stack direction="row" spacing={2} flexWrap="wrap">
              <TextField
                select
                label="Cliente"
                value={form.cliente_id}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    cliente_id: e.target.value,
                  }))
                }
                inputProps={{
                  "data-testid": "select-contrato-cliente",
                }}
                sx={{ flex: 1, minWidth: 200 }}
                fullWidth
                required
              >
                <MenuItem value="">
                  <em>Seleccione un cliente</em>
                </MenuItem>

                {clientes.map((cliente) => (
                  <MenuItem key={cliente.id} value={cliente.id}>
                    {cliente.nombre}
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                label="Título"
                value={form.titulo}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    titulo: e.target.value,
                  }))
                }
                inputProps={{
                  "data-testid": "input-contrato-titulo",
                }}
                sx={{ flex: 1, minWidth: 200 }}
                fullWidth
                required
              />
            </Stack>

            <Stack direction="row" spacing={2} flexWrap="wrap">
              <TextField
                label="Fecha inicio"
                type="date"
                value={form.fecha_inicio}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    fecha_inicio: e.target.value,
                  }))
                }
                InputLabelProps={{ shrink: true }}
                inputProps={{
                  "data-testid": "input-contrato-fecha-inicio",
                }}
                sx={{ flex: 1, minWidth: 200 }}
                fullWidth
                required
              />

              <TextField
                label="Fecha fin"
                type="date"
                value={form.fecha_fin}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    fecha_fin: e.target.value,
                  }))
                }
                InputLabelProps={{ shrink: true }}
                inputProps={{
                  "data-testid": "input-contrato-fecha-fin",
                }}
                sx={{ flex: 1, minWidth: 200 }}
                fullWidth
                required
              />
            </Stack>

            <TextField
              label="Descripción"
              multiline
              rows={3}
              value={form.descripcion}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  descripcion: e.target.value,
                }))
              }
              inputProps={{
                "data-testid": "input-contrato-descripcion",
              }}
              fullWidth
            />

            {isEdit && (
              <Stack spacing={1}>
                <Typography variant="subtitle1" fontWeight={600}>
                  Documentos actuales ({documentos.length})
                </Typography>

                {documentos.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    Este contrato todavía no tiene documentos.
                  </Typography>
                ) : (
                  <List dense>
                    {documentos.map((documento) => (
                      <ListItem key={documento.id}>
                        <ListItemText
                          primary={documento.nombre_archivo}
                          secondary={formatoTamano(
                            documento.tamano_bytes || 0
                          )}
                        />
                      </ListItem>
                    ))}
                  </List>
                )}
              </Stack>
            )}

            <Stack spacing={1}>
              <Typography variant="subtitle1" fontWeight={600}>
                {isEdit
                  ? "Agregar nuevos documentos"
                  : "Adjuntar documentos"}
              </Typography>

              <TextField
                key={inputKey}
                type="file"
                label="Seleccionar documentos"
                InputLabelProps={{ shrink: true }}
                inputProps={{
                  accept: ".pdf,.doc,.jpg,.jpeg,.png",
                  multiple: true,
                  "data-testid": "input-contrato-archivo",
                }}
                onChange={handleFilesChange}
                fullWidth
                helperText={`Máximo 10 documentos por contrato. 5 MB por archivo. Formatos: PDF, DOC, JPG y PNG. Actualmente: ${documentos.length + files.length}/10`}
              />

              {files.length > 0 && (
                <List dense>
                  {files.map((file, index) => (
                    <ListItem
                      key={`${file.name}-${file.lastModified}-${index}`}
                      secondaryAction={
                        <IconButton
                          edge="end"
                          color="error"
                          onClick={() => quitarArchivo(index)}
                          aria-label={`Quitar ${file.name}`}
                        >
                          <DeleteOutlineIcon />
                        </IconButton>
                      }
                    >
                      <ListItemText
                        primary={file.name}
                        secondary={formatoTamano(file.size)}
                      />
                    </ListItem>
                  ))}
                </List>
              )}
            </Stack>

            <Stack direction="row" spacing={2} justifyContent="flex-end">
              <Button
                variant="outlined"
                data-testid="button-contrato-cancelar"
                onClick={() => navigate("/contratos")}
                sx={{ minWidth: 120 }}
              >
                Cancelar
              </Button>

              <Button
                variant="contained"
                data-testid="button-contrato-guardar"
                onClick={onSubmit}
                disabled={loading}
                startIcon={isEdit ? <EditIcon /> : <DescriptionIcon />}
                sx={{
                  minWidth: 150,
                  backgroundColor: "#1B7576",
                  "&:hover": {
                    backgroundColor: "#155a5b",
                  },
                }}
              >
                {loading
                  ? "Guardando..."
                  : isEdit
                    ? "Actualizar Contrato"
                    : "Crear Contrato"}
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
