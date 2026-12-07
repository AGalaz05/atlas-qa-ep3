
const express = require("express");
const multer = require("multer");
const path = require("path");
const { pool } = require("../db");
const {
  verificarToken,
  soloAdministrador,
} = require("../middlewares/authMiddleware");

const router = express.Router();

const MAX_DOCUMENTOS = 5;
const MAX_FILE_SIZE = 5 * 1024 * 1024;

const MIME_POR_EXTENSION = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
};

function crearErrorArchivo(mensaje, status = 400) {
  const error = new Error(mensaje);
  error.status = status;
  return error;
}

// CONFIGURACIÓN DE CARGA MÚLTIPLE
const multerUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: MAX_DOCUMENTOS,
  },
  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    const mimeEsperado = MIME_POR_EXTENSION[extension];

    if (!mimeEsperado || file.mimetype !== mimeEsperado) {
      return cb(
        crearErrorArchivo(
          "Formato no permitido. Adjunta PDF, DOC, DOCX, XLS, XLSX, JPG o PNG."
        )
      );
    }

    cb(null, true);
  },
}).fields([
  { name: "files", maxCount: MAX_DOCUMENTOS },
  { name: "file", maxCount: 1 },
]);

// RECIBIR Y VALIDAR DOCUMENTOS
function recibirDocumentos(req, res, next) {
  multerUpload(req, res, (error) => {
    if (error) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({
          error: "Archivo demasiado grande",
          glosa: "Cada documento puede pesar como máximo 5 MB.",
        });
      }

      if (
        error.code === "LIMIT_FILE_COUNT" ||
        error.code === "LIMIT_UNEXPECTED_FILE"
      ) {
        return res.status(400).json({
          error: "Cantidad de documentos no permitida",
          glosa: `Se permiten hasta ${MAX_DOCUMENTOS} documentos por contrato.`,
        });
      }

      return res.status(error.status || 400).json({
        error: "No se pudo recibir el documento",
        glosa: error.message,
      });
    }

    const documentosNuevos = [
      ...(req.files?.files || []),
      ...(req.files?.file || []),
    ];

    if (documentosNuevos.length > MAX_DOCUMENTOS) {
      return res.status(400).json({
        error: "Cantidad de documentos no permitida",
        glosa: `Se permiten hasta ${MAX_DOCUMENTOS} documentos por contrato.`,
      });
    }

    try {
      documentosNuevos.forEach(validarFirmaDocumento);
    } catch (validationError) {
      return res.status(400).json({
        error: "Documento inválido",
        glosa: validationError.message,
      });
    }

    req.documentosNuevos = documentosNuevos;
    next();
  });
}

// VALIDAR FIRMA REAL DEL ARCHIVO
function validarFirmaDocumento(file) {
  const extension = path.extname(file.originalname || "").toLowerCase();
  const mime = MIME_POR_EXTENSION[extension];
  const buffer = file.buffer;

  if (!buffer || buffer.length === 0) {
    throw new Error("Uno de los documentos está vacío.");
  }

  let firmaValida = false;

  if (mime === "application/pdf") {
    firmaValida =
      buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  } else if (mime === "image/jpeg") {
    firmaValida =
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff;
  } else if (mime === "image/png") {
    firmaValida = buffer
      .subarray(0, 8)
      .equals(Buffer.from("89504e470d0a1a0a", "hex"));
  } else if (
    mime === "application/msword" ||
    mime === "application/vnd.ms-excel"
  ) {
    firmaValida = buffer
      .subarray(0, 8)
      .equals(Buffer.from("d0cf11e0a1b11ae1", "hex"));
  } else if (
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    firmaValida = buffer
      .subarray(0, 4)
      .equals(Buffer.from("504b0304", "hex"));
  }

  if (!firmaValida) {
    throw new Error(
      `El contenido del archivo ${file.originalname} no coincide con su formato declarado.`
    );
  }
}

// LIMPIAR NOMBRE DEL ARCHIVO
function nombreArchivoSeguro(originalname) {
  const nombreBase = String(originalname || "documento")
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();

  return (nombreBase || "documento").slice(0, 255);
}

// OBTENER ID DEL USUARIO
function obtenerUsuarioId(req) {
  const usuarioId = Number(req.user?.usuarioId);

  return Number.isSafeInteger(usuarioId) && usuarioId > 0
    ? usuarioId
    : null;
}

// GUARDAR DOCUMENTOS EN POSTGRESQL
async function insertarDocumentos(db, contratoId, documentos, usuarioId) {
  const insertados = [];

  for (const file of documentos) {
    const extension = path.extname(file.originalname || "").toLowerCase();
    const mimeType = MIME_POR_EXTENSION[extension];
    const nombreArchivo = nombreArchivoSeguro(file.originalname);

    const result = await db.query(
      `INSERT INTO public.documentos_contrato
        (contract_id, document, nombre_archivo, mime_type, tamano_bytes, usuario_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, contract_id, nombre_archivo, mime_type,
                 tamano_bytes, usuario_id, created_at`,
      [
        contratoId,
        file.buffer,
        nombreArchivo,
        mimeType,
        file.size,
        usuarioId,
      ]
    );

    insertados.push(result.rows[0]);
  }

  return insertados;
}

// VERIFICAR QUE EL CONTRATO PERTENEZCA A LA EMPRESA
async function verificarContratoEmpresa(db, contratoId, empresaId) {
  const result = await db.query(
    `SELECT c.id, c.cliente_id, c.titulo
     FROM contratos c
     INNER JOIN clientes cl ON cl.id = c.cliente_id
     WHERE c.id = $1 AND cl.empresa_id = $2`,
    [contratoId, empresaId]
  );

  return result.rows[0] || null;
}

// ENVIAR ARCHIVO PARA DESCARGA O VISUALIZACIÓN
function enviarArchivo(res, documento, modo = "attachment") {
  const nombre = nombreArchivoSeguro(documento.nombre_archivo);

  const nombreAscii = nombre
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/"/g, "");

  const nombreCodificado = encodeURIComponent(nombre);

  res.setHeader(
    "Content-Type",
    documento.mime_type || "application/octet-stream"
  );

  res.setHeader("X-Content-Type-Options", "nosniff");

  res.setHeader(
    "Content-Disposition",
    `${modo}; filename="${nombreAscii}"; filename*=UTF-8''${nombreCodificado}`
  );

  res.setHeader("Content-Length", documento.document.length);

  return res.send(documento.document);
}

// ==========================================
// CREAR CONTRATO Y GUARDAR DOCUMENTOS
// ==========================================
router.post(
  "/",
  verificarToken,
  soloAdministrador,
  recibirDocumentos,
  async (req, res) => {
    const {
      cliente_id,
      titulo,
      descripcion = null,
      fecha_inicio,
      fecha_fin,
    } = req.body;

    if (!req.user.empresaId) {
      return res.status(403).json({
        error: "Usuario sin empresa asociada",
      });
    }

    const clienteId = Number(cliente_id);

    if (!Number.isSafeInteger(clienteId) || clienteId <= 0) {
      return res.status(400).json({
        error: "Identificador de cliente inválido",
      });
    }

    const usuarioId = obtenerUsuarioId(req);

    if (!usuarioId) {
      return res.status(401).json({
        error: "Token sin identificador de usuario válido",
      });
    }

    let db;

    try {
      db = await pool.connect();
      await db.query("BEGIN");

      const clienteExiste = await db.query(
        "SELECT id FROM clientes WHERE id = $1 AND empresa_id = $2",
        [clienteId, req.user.empresaId]
      );

      if (clienteExiste.rows.length === 0) {
        await db.query("ROLLBACK");

        return res.status(404).json({
          error: "Cliente no encontrado",
        });
      }

      const contractInsert = await db.query(
        `INSERT INTO contratos
          (cliente_id, titulo, descripcion, fecha_inicio, fecha_fin)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [clienteId, titulo, descripcion, fecha_inicio, fecha_fin]
      );

      const contrato = contractInsert.rows[0];

      const documentos = await insertarDocumentos(
        db,
        contrato.id,
        req.documentosNuevos || [],
        usuarioId
      );

      await db.query(
        "INSERT INTO auditoria (usuario_id, accion) VALUES ($1, $2)",
        [
          req.user.nombreUsuario || null,
          `CONTRATOS_CREAR: creó contrato ${titulo} para cliente ${clienteId}; documentos: ${documentos.length}`,
        ]
      );

      await db.query("COMMIT");

      res.status(201).json({
        ...contrato,
        documentos,
      });
    } catch (err) {
      if (db) await db.query("ROLLBACK").catch(() => {});

      console.error(err);

      res.status(500).json({
        error: "Error al crear contrato",
        glosa: err.message,
      });
    } finally {
      if (db) db.release();
    }
  }
);

// ==========================================
// LISTAR CONTRATOS
// ==========================================
router.get("/", verificarToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.id, c.titulo, c.descripcion, c.fecha_inicio,
              c.fecha_fin, c.created_at, cl.nombre AS cliente_nombre,
              COUNT(dc.id)::int AS documentos_count
       FROM contratos c
       INNER JOIN clientes cl ON cl.id = c.cliente_id
       LEFT JOIN documentos_contrato dc ON dc.contract_id = c.id
       WHERE cl.empresa_id = $1
       GROUP BY c.id, cl.nombre
       ORDER BY c.id DESC`,
      [req.user.empresaId]
    );

    res.json(result.rows);
  } catch (err) {
    console.error(err);

    res.status(500).json({
      error: "Error al listar contratos",
      glosa: err.message,
    });
  }
});

// ==========================================
// CONTRATOS POR VENCER Y VENCIDOS
// ==========================================
router.get("/estados", verificarToken, async (req, res) => {
  try {
    const empresaId = req.user.empresaId;

    const hoyFormateado = new Date().toISOString().split("T")[0];

    const fecha30Dias = new Date();
    fecha30Dias.setDate(fecha30Dias.getDate() + 30);

    const fecha30DiasFormateada = fecha30Dias
      .toISOString()
      .split("T")[0];

    const porVencer = await pool.query(
      `SELECT c.id, c.cliente_id, c.titulo, c.descripcion,
              c.fecha_inicio, c.fecha_fin, c.created_at
       FROM contratos c
       INNER JOIN clientes cl ON cl.id = c.cliente_id
       WHERE cl.empresa_id = $1
         AND c.fecha_fin >= $2
         AND c.fecha_fin <= $3
       ORDER BY c.fecha_fin ASC
       LIMIT 3`,
      [empresaId, hoyFormateado, fecha30DiasFormateada]
    );

    const vencidos = await pool.query(
      `SELECT c.id, c.cliente_id, c.titulo, c.descripcion,
              c.fecha_inicio, c.fecha_fin, c.created_at
       FROM contratos c
       INNER JOIN clientes cl ON cl.id = c.cliente_id
       WHERE cl.empresa_id = $1
         AND c.fecha_fin < $2
       ORDER BY c.fecha_fin DESC
       LIMIT 3`,
      [empresaId, hoyFormateado]
    );

    res.json([
      ...porVencer.rows.map((c) => ({
        ...c,
        estado: "por_vencer",
      })),
      ...vencidos.rows.map((c) => ({
        ...c,
        estado: "vencido",
      })),
    ]);
  } catch (err) {
    console.error(err);

    res.status(500).json({
      error: "Error al obtener contratos por estado",
      glosa: err.message,
    });
  }
});

// ==========================================
// DASHBOARD
// ==========================================
router.get("/dashboard", verificarToken, async (req, res) => {
  try {
    const empresaId = req.user.empresaId;
    const hoy = new Date();
    const hoyFormateado = hoy.toISOString().split("T")[0];

    const sumarDias = (dias) => {
      const fecha = new Date(hoy);
      fecha.setDate(fecha.getDate() + dias);

      return fecha.toISOString().split("T")[0];
    };

    const [usuarios, clientes, d7, d15, d30] = await Promise.all([
      pool.query(
        "SELECT COUNT(*) AS total FROM empresa_usuarios WHERE empresa_id = $1",
        [empresaId]
      ),

      pool.query(
        "SELECT COUNT(*) AS total FROM clientes WHERE empresa_id = $1",
        [empresaId]
      ),

      pool.query(
        `SELECT COUNT(*) AS total
         FROM contratos c
         INNER JOIN clientes cl ON cl.id = c.cliente_id
         WHERE cl.empresa_id = $1
           AND c.fecha_fin >= $2 AND c.fecha_fin <= $3`,
        [empresaId, hoyFormateado, sumarDias(7)]
      ),

      pool.query(
        `SELECT COUNT(*) AS total
         FROM contratos c
         INNER JOIN clientes cl ON cl.id = c.cliente_id
         WHERE cl.empresa_id = $1
           AND c.fecha_fin >= $2 AND c.fecha_fin <= $3`,
        [empresaId, hoyFormateado, sumarDias(15)]
      ),

      pool.query(
        `SELECT COUNT(*) AS total
         FROM contratos c
         INNER JOIN clientes cl ON cl.id = c.cliente_id
         WHERE cl.empresa_id = $1
           AND c.fecha_fin >= $2 AND c.fecha_fin <= $3`,
        [empresaId, hoyFormateado, sumarDias(30)]
      ),
    ]);

    res.json({
      totalUsuarios: parseInt(usuarios.rows[0].total, 10),
      totalClientes: parseInt(clientes.rows[0].total, 10),
      contratosVencen7Dias: parseInt(d7.rows[0].total, 10),
      contratosVencen15Dias: parseInt(d15.rows[0].total, 10),
      contratosVencen30Dias: parseInt(d30.rows[0].total, 10),
    });
  } catch (err) {
    console.error(err);

    res.status(500).json({
      error: "Error al obtener estadísticas",
      glosa: err.message,
    });
  }
});

// ==========================================
// OBTENER DETALLE DEL CONTRATO
// ==========================================
router.get("/:id", verificarToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT c.id, c.cliente_id, c.titulo, c.descripcion,
              c.fecha_inicio, c.fecha_fin, c.created_at
       FROM contratos c
       INNER JOIN clientes cl ON cl.id = c.cliente_id
       WHERE c.id = $1 AND cl.empresa_id = $2`,
      [req.params.id, req.user.empresaId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "No encontrado",
      });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);

    res.status(500).json({
      error: "Error al obtener contrato",
      glosa: err.message,
    });
  }
});

// ==========================================
// LISTAR DOCUMENTOS DE UN CONTRATO
// ==========================================
router.get("/:id/documents", verificarToken, async (req, res) => {
  try {
    const contrato = await verificarContratoEmpresa(
      pool,
      req.params.id,
      req.user.empresaId
    );

    if (!contrato) {
      return res.status(404).json({
        error: "Contrato no encontrado",
      });
    }

    const result = await pool.query(
      `SELECT dc.id, dc.contract_id, dc.nombre_archivo,
              dc.mime_type, dc.tamano_bytes,
              dc.usuario_id, dc.created_at
       FROM documentos_contrato dc
       WHERE dc.contract_id = $1
       ORDER BY dc.created_at DESC NULLS LAST, dc.id DESC`,
      [req.params.id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error(err);

    res.status(500).json({
      error: "Error al listar documentos",
      glosa: err.message,
    });
  }
});

// ==========================================
// DESCARGAR UN DOCUMENTO INDIVIDUAL
// ==========================================
router.get(
  "/:id/documents/:documentId/download",
  verificarToken,
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT dc.id, dc.document, dc.nombre_archivo,
                dc.mime_type, dc.tamano_bytes
         FROM documentos_contrato dc
         INNER JOIN contratos c ON c.id = dc.contract_id
         INNER JOIN clientes cl ON cl.id = c.cliente_id
         WHERE c.id = $1
           AND dc.id = $2
           AND cl.empresa_id = $3`,
        [
          req.params.id,
          req.params.documentId,
          req.user.empresaId,
        ]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: "Documento no encontrado o sin acceso",
        });
      }

      return enviarArchivo(res, result.rows[0], "attachment");
    } catch (err) {
      console.error(err);

      res.status(500).json({
        error: "Error al descargar documento",
        glosa: err.message,
      });
    }
  }
);

// ==========================================
// ELIMINAR UN DOCUMENTO INDIVIDUAL
// ==========================================
router.delete(
  "/:id/documents/:documentId",
  verificarToken,
  soloAdministrador,
  async (req, res) => {
    let db;

    try {
      db = await pool.connect();
      await db.query("BEGIN");

      const contrato = await verificarContratoEmpresa(
        db,
        req.params.id,
        req.user.empresaId
      );

      if (!contrato) {
        await db.query("ROLLBACK");

        return res.status(404).json({
          error: "Contrato no encontrado",
        });
      }

      const deleted = await db.query(
        `DELETE FROM documentos_contrato
         WHERE id = $1 AND contract_id = $2
         RETURNING id, nombre_archivo`,
        [req.params.documentId, req.params.id]
      );

      if (deleted.rows.length === 0) {
        await db.query("ROLLBACK");

        return res.status(404).json({
          error: "Documento no encontrado",
        });
      }

      await db.query(
        "INSERT INTO auditoria (usuario_id, accion) VALUES ($1, $2)",
        [
          req.user.nombreUsuario || null,
          `DOCUMENTO_CONTRATO_ELIMINAR: eliminó ${deleted.rows[0].nombre_archivo} del contrato ${req.params.id}`,
        ]
      );

      await db.query("COMMIT");

      res.json({
        deleted: true,
        documentoId: deleted.rows[0].id,
      });
    } catch (err) {
      if (db) await db.query("ROLLBACK").catch(() => {});

      console.error(err);

      res.status(500).json({
        error: "Error al eliminar documento",
        glosa: err.message,
      });
    } finally {
      if (db) db.release();
    }
  }
);

// ==========================================
// ACTUALIZAR CONTRATO Y AGREGAR DOCUMENTOS
// ==========================================
router.put(
  "/:id",
  verificarToken,
  soloAdministrador,
  recibirDocumentos,
  async (req, res) => {
    let db;

    try {
      db = await pool.connect();
      await db.query("BEGIN");

      const empresaId = req.user.empresaId;
      const contratoId = req.params.id;

      const contratoExistente = await verificarContratoEmpresa(
        db,
        contratoId,
        empresaId
      );

      if (!contratoExistente) {
        await db.query("ROLLBACK");

        return res.status(404).json({
          error: "No encontrado",
        });
      }

      const {
        cliente_id,
        titulo,
        descripcion,
        fecha_inicio,
        fecha_fin,
      } = req.body;

      const updates = [];
      const values = [];
      let paramIndex = 1;

      if (cliente_id !== undefined) {
        const clienteId = Number(cliente_id);

        if (!Number.isSafeInteger(clienteId) || clienteId <= 0) {
          await db.query("ROLLBACK");

          return res.status(400).json({
            error: "Identificador de cliente inválido",
          });
        }

        const clienteValido = await db.query(
          "SELECT id FROM clientes WHERE id = $1 AND empresa_id = $2",
          [clienteId, empresaId]
        );

        if (clienteValido.rows.length === 0) {
          await db.query("ROLLBACK");

          return res.status(404).json({
            error: "Cliente no encontrado en esta empresa",
          });
        }

        updates.push(`cliente_id = $${paramIndex++}`);
        values.push(clienteId);
      }

      if (titulo !== undefined) {
        updates.push(`titulo = $${paramIndex++}`);
        values.push(titulo);
      }

      if (descripcion !== undefined) {
        updates.push(`descripcion = $${paramIndex++}`);
        values.push(descripcion);
      }

      if (fecha_inicio !== undefined) {
        updates.push(`fecha_inicio = $${paramIndex++}`);
        values.push(fecha_inicio);
      }

      if (fecha_fin !== undefined) {
        updates.push(`fecha_fin = $${paramIndex++}`);
        values.push(fecha_fin);
      }

      let updatedRow = contratoExistente;

      if (updates.length > 0) {
        values.push(contratoId);

        const result = await db.query(
          `UPDATE contratos SET ${updates.join(", ")}
           WHERE id = $${paramIndex}
           RETURNING *`,
          values
        );

        updatedRow = result.rows[0];
      }

      const documentos = req.documentosNuevos || [];

      if (documentos.length > 0) {
        const usuarioId = obtenerUsuarioId(req);

        if (!usuarioId) {
          await db.query("ROLLBACK");

          return res.status(401).json({
            error: "Token sin identificador de usuario válido",
          });
        }

        const countResult = await db.query(
          "SELECT COUNT(*)::int AS total FROM documentos_contrato WHERE contract_id = $1",
          [contratoId]
        );

        const totalActual = countResult.rows[0].total;

        if (totalActual + documentos.length > MAX_DOCUMENTOS) {
          await db.query("ROLLBACK");

          return res.status(400).json({
            error: "Límite de documentos excedido",
            glosa: `El contrato ya tiene ${totalActual} documento(s). El máximo permitido es ${MAX_DOCUMENTOS}.`,
          });
        }

        await insertarDocumentos(
          db,
          contratoId,
          documentos,
          usuarioId
        );
      }

      await db.query(
        "INSERT INTO auditoria (usuario_id, accion) VALUES ($1, $2)",
        [
          req.user.nombreUsuario || null,
          `CONTRATOS_ACTUALIZAR: actualizó contrato ID ${contratoId}; documentos agregados: ${documentos.length}`,
        ]
      );

      await db.query("COMMIT");

      res.json(updatedRow);
    } catch (err) {
      if (db) await db.query("ROLLBACK").catch(() => {});

      console.error(err);

      res.status(500).json({
        error: "Error al actualizar contrato",
        glosa: err.message,
      });
    } finally {
      if (db) db.release();
    }
  }
);

// ==========================================
// RUTA ANTIGUA: VISUALIZAR EL ÚLTIMO DOCUMENTO
// ==========================================
router.get("/:id/file", verificarToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT dc.id, dc.document, dc.nombre_archivo,
              dc.mime_type, dc.tamano_bytes
       FROM documentos_contrato dc
       INNER JOIN contratos c ON c.id = dc.contract_id
       INNER JOIN clientes cl ON cl.id = c.cliente_id
       WHERE dc.contract_id = $1
         AND cl.empresa_id = $2
       ORDER BY dc.id DESC
       LIMIT 1`,
      [req.params.id, req.user.empresaId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "Documento no encontrado o sin acceso",
      });
    }

    return enviarArchivo(res, result.rows[0], "inline");
  } catch (err) {
    console.error(err);

    res.status(500).json({
      error: "Error al obtener archivo",
      glosa: err.message,
    });
  }
});

// ==========================================
// ELIMINAR CONTRATO Y SUS DOCUMENTOS
// ==========================================
router.delete(
  "/:id",
  verificarToken,
  soloAdministrador,
  async (req, res) => {
    let db;

    try {
      db = await pool.connect();
      await db.query("BEGIN");

      const contrato = await verificarContratoEmpresa(
        db,
        req.params.id,
        req.user.empresaId
      );

      if (!contrato) {
        await db.query("ROLLBACK");

        return res.status(404).json({
          error: "No encontrado",
        });
      }

      await db.query(
        "DELETE FROM documentos_contrato WHERE contract_id = $1",
        [req.params.id]
      );

      await db.query(
        "DELETE FROM contratos WHERE id = $1",
        [req.params.id]
      );

      await db.query(
        "INSERT INTO auditoria (usuario_id, accion) VALUES ($1, $2)",
        [
          req.user.nombreUsuario || null,
          `CONTRATOS_ELIMINAR: eliminó contrato ID ${req.params.id}`,
        ]
      );

      await db.query("COMMIT");

      res.json({ deleted: true });
    } catch (err) {
      if (db) await db.query("ROLLBACK").catch(() => {});

      console.error(err);

      res.status(500).json({
        error: "Error al eliminar contrato",
        glosa: err.message,
      });
    } finally {
      if (db) db.release();
    }
  }
);

module.exports = router;
