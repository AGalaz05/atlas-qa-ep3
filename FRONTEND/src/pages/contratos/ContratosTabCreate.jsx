
import { useState, useEffect } from "react";
import {
  Button,
  CardContent,
  Stack,
  TextField,
  Typography,
  Divider,
  MenuItem,
} from "@mui/material";
import DescriptionIcon from "@mui/icons-material/Description";
import AttachFileIcon from "@mui/icons-material/AttachFile";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import { api } from "../../lib/api";
import { toast } from "sonner";

const MAX_DOCUMENTOS = 10;
const MAX_FILE_SIZE = 5 * 1024 * 1024;

const EXTENSIONES_PERMITIDAS = [
  ".pdf", ".doc", ".docx", ".xls", ".xlsx",
  ".jpg", ".jpeg", ".png",
];

export default function ContratosTabCreate({ onSuccess, onLoad }) {
  const [form, setForm] = useState({
    cliente_id: "",
    titulo: "",
    fecha_inicio: "",
    fecha_fin: "",
    descripcion: "",
  });

  const [clientes, setClientes] = useState([]);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);

  useEffect(() => {
    const cargarClientes = async () => {
      try {
        const { data } = await api.get("/clientes");
        setClientes(data || []);
      } catch (error) {
        console.error("Error al cargar clientes:", error);
      }
    };

    cargarClientes();
  }, []);

  const seleccionarArchivos = (event) => {
    const seleccionados = Array.from(event.target.files || []);

    if (seleccionados.length > MAX_DOCUMENTOS) {
      toast.error("Puedes seleccionar hasta 10 documentos.");
      setFiles([]);
      setFileInputKey((key) => key + 1);
      return;
    }

    for (const file of seleccionados) {
      const extension = "." + file.name.split(".").pop().toLowerCase();

      if (!EXTENSIONES_PERMITIDAS.includes(extension)) {
        toast.error(`Formato no permitido: ${file.name}`);
        return;
      }

      if (file.size > MAX_FILE_SIZE) {
        toast.error(`${file.name} supera el límite de 5 MB.`);
        return;
      }
    }

    setFiles(seleccionados);
  };

  const limpiarFormulario = () => {
    setForm({
      cliente_id: "",
      titulo: "",
      fecha_inicio: "",
      fecha_fin: "",
      descripcion: "",
    });

    setFiles([]);
    setFileInputKey((key) => key + 1);
  };

  const onCreate = async () => {
    if (
      !form.cliente_id ||
      !form.titulo.trim() ||
      !form.fecha_inicio ||
      !form.fecha_fin
    ) {
      toast.error("Completa todos los campos obligatorios.");
      return;
    }

    if (form.fecha_fin < form.fecha_inicio) {
      toast.error("La fecha de término no puede ser anterior al inicio.");
      return;
    }

    if (files.length > MAX_DOCUMENTOS) {
      toast.error("El máximo permitido es de 10 documentos.");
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

      await api.post("/contratos", formData);

      toast.success(
        `Contrato creado correctamente con ${files.length} documento(s).`
      );

      limpiarFormulario();

      await onLoad?.();
      onSuccess?.();
    } catch (error) {
      console.error("Error al crear contrato:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <CardContent className="!p-6">
      <div className="py-2">
        <Typography variant="h6" sx={{ fontWeight: 600 }}>
          Crear nuevo contrato
        </Typography>

        <Typography variant="body2" color="text.secondary">
          Ingresa los datos del contrato y adjunta los documentos
          correspondientes.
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
              setForm((f) => ({ ...f, cliente_id: e.target.value }))
            }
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
              setForm((f) => ({ ...f, titulo: e.target.value }))
            }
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
              setForm((f) => ({ ...f, fecha_inicio: e.target.value }))
            }
            InputLabelProps={{ shrink: true }}
            sx={{ flex: 1, minWidth: 200 }}
            fullWidth
            required
          />

          <TextField
            label="Fecha fin"
            type="date"
            value={form.fecha_fin}
            onChange={(e) =>
              setForm((f) => ({ ...f, fecha_fin: e.target.value }))
            }
            InputLabelProps={{ shrink: true }}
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
            setForm((f) => ({ ...f, descripcion: e.target.value }))
          }
          fullWidth
        />

        <Divider />

        <Typography variant="subtitle1" fontWeight={600}>
          Documentos del contrato
        </Typography>

        <TextField
          key={fileInputKey}
          type="file"
          label="Seleccionar documentos"
          InputLabelProps={{ shrink: true }}
          inputProps={{
            accept: ".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png",
            multiple: true,
          }}
          onChange={seleccionarArchivos}
          fullWidth
          helperText="Hasta 10 documentos. Máximo 5 MB por archivo. Formatos: PDF, DOC, DOCX, XLS, XLSX, JPG y PNG."
        />

        {files.length > 0 && (
          <Stack spacing={1}>
            <Typography variant="body2" fontWeight={600}>
              Documentos seleccionados ({files.length}/10)
            </Typography>

            {files.map((file, index) => (
              <Stack
                key={`${file.name}-${file.lastModified}-${index}`}
                direction="row"
                alignItems="center"
                spacing={1}
              >
                <AttachFileIcon color="action" fontSize="small" />

                <Typography
                  variant="body2"
                  sx={{ flex: 1, overflowWrap: "anywhere" }}
                >
                  {file.name} (
                  {(file.size / (1024 * 1024)).toFixed(2)} MB)
                </Typography>
              </Stack>
            ))}

            <Button
              size="small"
              color="error"
              startIcon={<DeleteOutlineIcon />}
              onClick={() => {
                setFiles([]);
                setFileInputKey((key) => key + 1);
              }}
              sx={{ alignSelf: "flex-start" }}
            >
              Quitar documentos seleccionados
            </Button>
          </Stack>
        )}

        <Stack direction="row" spacing={2} justifyContent="flex-end">
          <Button
            variant="contained"
            onClick={onCreate}
            disabled={loading}
            startIcon={<DescriptionIcon />}
            sx={{
              minWidth: 170,
              backgroundColor: "#1B7576",
              "&:hover": {
                backgroundColor: "#155a5b",
              },
            }}
          >
            {loading ? "Guardando..." : "Crear Contrato"}
          </Button>
        </Stack>
      </Stack>
    </CardContent>
  );
}
