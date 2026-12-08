INSERT INTO roles (id, nombre) OVERRIDING SYSTEM VALUE VALUES (1, 'administrador') ON CONFLICT DO NOTHING;
INSERT INTO roles (id, nombre) OVERRIDING SYSTEM VALUE VALUES (2, 'editor') ON CONFLICT DO NOTHING;

INSERT INTO empresas (id, nombre, correo) OVERRIDING SYSTEM VALUE VALUES (1, 'Empresa QA Alpha', 'alpha@qa.cl') ON CONFLICT DO NOTHING;
INSERT INTO empresas (id, nombre, correo) OVERRIDING SYSTEM VALUE VALUES (2, 'Empresa QA Beta', 'beta@qa.cl') ON CONFLICT DO NOTHING;

INSERT INTO usuarios (id, nombre_usuario, contrasena_hash, correo) OVERRIDING SYSTEM VALUE VALUES (1, 'admin_qa', 'AdminQA1234!', 'admin@qa.cl') ON CONFLICT DO NOTHING;
INSERT INTO usuarios (id, nombre_usuario, contrasena_hash, correo) OVERRIDING SYSTEM VALUE VALUES (2, 'editor_qa', 'EditorQA1234!', 'editor@qa.cl') ON CONFLICT DO NOTHING;

INSERT INTO empresa_usuarios (empresa_id, usuario_id, rol_id) VALUES (1, 1, 1) ON CONFLICT DO NOTHING;
INSERT INTO empresa_usuarios (empresa_id, usuario_id, rol_id) VALUES (1, 2, 2) ON CONFLICT DO NOTHING;

INSERT INTO clientes (id, nombre, correo, empresa_id) OVERRIDING SYSTEM VALUE VALUES (999, 'Cliente Empresa Beta', 'secreto@beta.cl', 2) ON CONFLICT DO NOTHING;