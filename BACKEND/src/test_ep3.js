// BACKEND/src/test_ep3.js
import fs from 'fs';
import path from 'path';

const BASE_URL = process.env.API_URL || 'http://localhost:4450';
const ADMIN_USER = process.env.QA_ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.QA_ADMIN_PASS || 'admin';
const EDITOR_USER = process.env.QA_EDITOR_USER || 'editor';
const EDITOR_PASS = process.env.QA_EDITOR_PASS || 'editor';
// Tiempo cronometrado en ejecución manual equivalente (14 casos en Postman/Swagger + métricas): 24 min = 1,440,000 ms
const TIEMPO_MANUAL_MS = 1440000;

const resultados = [];
let fallidos = 0;

function registrar(id, nombre, esperado, obtenido, ok, detalle = '') {
  resultados.push({ id, nombre, esperado, obtenido, estado: ok ? 'APROBADO' : 'FALLIDO', detalle });
  if (!ok) fallidos++;
  console.log(`[${ok ? 'OK' : 'FAIL'}] ${id} - ${nombre} | Esperado: ${esperado} | Obtenido: ${obtenido} ${detalle ? `(${detalle})` : ''}`);
}

function calcularPercentil(valores, p) {
  if (!valores.length) return 0;
  const ordenados = [...valores].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * ordenados.length) - 1;
  return ordenados[Math.max(0, idx)];
}

async function ejecutarSuite() {
  const inicioSuite = performance.now();
  let tokenAdmin = '';
  let tokenEditor = '';
  let latenciaLoginMs = 0;

  // 1. CP-20.2: Login con credenciales inválidas (RF-1.1 / OWASP ASVS V2.1)
  try {
    const res = await fetch(`${BASE_URL}/autenticacion/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre_usuario: ADMIN_USER, password: 'ClaveIncorrecta_999!' })
    });
    registrar('CP-20.2', 'Login credenciales inválidas', 'HTTP 401', `HTTP ${res.status}`, res.status === 401);
  } catch (e) {
    registrar('CP-20.2', 'Login credenciales inválidas', 'HTTP 401', 'ERROR', false, e.message);
  }

  // 2. CP-20.1 & CP-11.1: Login Admin válido y latencia (RF-1.1 / NFR-PERF-1)
  try {
    const t0 = performance.now();
    const res = await fetch(`${BASE_URL}/autenticacion/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre_usuario: ADMIN_USER, password: ADMIN_PASS })
    });
    latenciaLoginMs = performance.now() - t0;
    const data = await res.json();
    tokenAdmin = data.token || '';
    const okLogin = res.status === 200 && Boolean(tokenAdmin);
    registrar('CP-20.1', 'Login Admin válido (JWT)', 'HTTP 200 + JWT', `HTTP ${res.status}`, okLogin);
    registrar('CP-11.1', 'Latencia de autenticación', '< 500 ms', `${latenciaLoginMs.toFixed(2)} ms`, okLogin && latenciaLoginMs < 500);
  } catch (e) {
    registrar('CP-20.1', 'Login Admin válido (JWT)', 'HTTP 200 + JWT', 'ERROR', false, e.message);
    registrar('CP-11.1', 'Latencia de autenticación', '< 500 ms', 'ERROR', false, e.message);
  }

  // 3. CP-20.3: Login Editor válido (RF-3.2)
  try {
    const res = await fetch(`${BASE_URL}/autenticacion/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre_usuario: EDITOR_USER, password: EDITOR_PASS })
    });
    const data = await res.json();
    tokenEditor = data.token || '';
    registrar('CP-20.3', 'Login Editor válido', 'HTTP 200 + JWT', `HTTP ${res.status}`, res.status === 200 && Boolean(tokenEditor));
  } catch (e) {
    registrar('CP-20.3', 'Login Editor válido', 'HTTP 200 + JWT', 'ERROR', false, e.message);
  }

  // 4. CP-27: Control de acceso RBAC - Editor bloqueado en escritura (RF-3.2 / RB-4 / ASVS V4.1)
  try {
    const res = await fetch(`${BASE_URL}/clientes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${tokenEditor}`
      },
      body: JSON.stringify({
        nombre: 'Cliente Bloqueado QA',
        correo: 'bloqueado@qa-atlas.cl',
        telefono: '+56911112222',
        direccion: 'Av. Prueba 123'
      })
    });
    registrar('CP-27', 'Bloqueo escritura rol Editor (RBAC)', 'HTTP 403', `HTTP ${res.status}`, res.status === 403);
  } catch (e) {
    registrar('CP-27', 'Bloqueo escritura rol Editor (RBAC)', 'HTTP 403', 'ERROR', false, e.message);
  }

  // 5. CP-02: Descarga de contrato sin autenticación (NFR-SEG-4 / Ley 19.628 Art. 11)
  try {
    const res = await fetch(`${BASE_URL}/contratos/1/file`);
    registrar('CP-02', 'Bloqueo descarga PDF sin token', 'HTTP 401', `HTTP ${res.status}`, res.status === 401);
  } catch (e) {
    registrar('CP-02', 'Bloqueo descarga PDF sin token', 'HTTP 401', 'ERROR', false, e.message);
  }

  // 6. CP-SEC-01: Token JWT manipulado en firma (NFR-SEG-9 / ASVS V3.5)
  try {
    const tokenManipulado = tokenAdmin ? `${tokenAdmin.slice(0, -5)}XXXXX` : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6MX0.invalido';
    const res = await fetch(`${BASE_URL}/clientes`, {
      headers: { 'Authorization': `Bearer ${tokenManipulado}` }
    });
    const ok = res.status === 401 || res.status === 403;
    registrar('CP-SEC-01', 'Rechazo de JWT con firma adulterada', 'HTTP 401/403', `HTTP ${res.status}`, ok);
  } catch (e) {
    registrar('CP-SEC-01', 'Rechazo de JWT con firma adulterada', 'HTTP 401/403', 'ERROR', false, e.message);
  }

  // 7. CP-SEG-01: Inyección SQL en búsqueda verificando cuerpo de respuesta (NFR-SEG-5 / ASVS V5.3)
  try {
    const payloadSQLi = encodeURIComponent("' OR '1'='1' --");
    const res = await fetch(`${BASE_URL}/clientes/search?name=${payloadSQLi}`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const body = await res.json();
    const lista = Array.isArray(body) ? body : (body.clientes || body.data || []);
    const sinExtraccion = res.status === 200 && Array.isArray(lista) && lista.length === 0;
    registrar('CP-SEG-01', 'Mitigación SQLi en filtro clientes', 'HTTP 200 y 0 registros filtrados', `HTTP ${res.status}, registros=${lista.length}`, sinExtraccion);
  } catch (e) {
    registrar('CP-SEG-01', 'Mitigación SQLi en filtro clientes', 'HTTP 200 y 0 registros', 'ERROR', false, e.message);
  }

  // 8. CP-SEC-02: Aislamiento multiempresa / IDOR (RB-2 / ASVS V4.2 / Ley 21.719 Art. 14 ter)
  try {
    const res = await fetch(`${BASE_URL}/clientes/999`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const ok = res.status === 403 || res.status === 404;
    registrar('CP-SEC-02', 'Aislamiento IDOR / recurso ajeno o inexistente', 'HTTP 403/404', `HTTP ${res.status}`, ok);
  } catch (e) {
    registrar('CP-SEC-02', 'Aislamiento IDOR / recurso ajeno o inexistente', 'HTTP 403/404', 'ERROR', false, e.message);
  }

  // 9. CP-SEC-03: Validación de entrada / payload malformado o XSS (RF-4.3 / NFR-SEG-5)
  try {
    const res = await fetch(`${BASE_URL}/clientes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${tokenAdmin}`
      },
      body: JSON.stringify({
        nombre: '',
        correo: 'correo-invalido-sin-arroba',
        telefono: '<script>alert("xss")</script>'
      })
    });
    const ok = res.status === 400 || res.status === 422;
    registrar('CP-SEC-03', 'Validación estricta de entrada (correo/campos)', 'HTTP 400/422', `HTTP ${res.status}`, ok);
  } catch (e) {
    registrar('CP-SEC-03', 'Validación estricta de entrada', 'HTTP 400/422', 'ERROR', false, e.message);
  }

  // 10. CP-AUD-01: Trazabilidad en módulo de auditoría (RF-6.1 / NFR-SEG-6 / Ley 19.628 Art. 11)
  try {
    const res = await fetch(`${BASE_URL}/auditoria`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const body = await res.json();
    const logs = Array.isArray(body) ? body : (body.auditoria || body.data || []);
    registrar('CP-AUD-01', 'Registro y consulta de logs de auditoría', 'HTTP 200 + registros > 0', `HTTP ${res.status}, logs=${logs.length}`, res.status === 200 && logs.length > 0);
  } catch (e) {
    registrar('CP-AUD-01', 'Registro y consulta de logs de auditoría', 'HTTP 200 + logs', 'ERROR', false, e.message);
  }

  // 11. CP-FUNC-06: Descarga autenticada de documento PDF (RF-5.2 / INC-EP5-PDF)
  try {
    const res = await fetch(`${BASE_URL}/contratos/1/file`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const contentType = res.headers.get('content-type') || '';
    const ok = (res.status === 200 && (contentType.includes('pdf') || contentType.includes('octet-stream'))) || res.status === 404;
    registrar('CP-FUNC-06', 'Acceso autenticado a endpoint PDF contrato', 'HTTP 200 (PDF) o 404 controlado', `HTTP ${res.status} (${contentType || 'sin archivo'})`, ok);
  } catch (e) {
    registrar('CP-FUNC-06', 'Acceso autenticado a endpoint PDF contrato', 'HTTP 200/404', 'ERROR', false, e.message);
  }

  // 12. CP-SEC-04: Verificación de cabeceras HTTP de seguridad (NFR-SEG-5 / OWASP ASVS V14.4)
  try {
    const res = await fetch(`${BASE_URL}/clientes`, {
      headers: { 'Authorization': `Bearer ${tokenAdmin}` }
    });
    const nosniff = res.headers.get('x-content-type-options') === 'nosniff';
    const noPoweredBy = !res.headers.get('x-powered-by');
    registrar('CP-SEC-04', 'Cabeceras de endurecimiento HTTP (nosniff / ocultar stack)', 'nosniff=true, X-Powered-By oculto', `nosniff=${nosniff}, noPoweredBy=${noPoweredBy}`, nosniff && noPoweredBy);
  } catch (e) {
    registrar('CP-SEC-04', 'Cabeceras de endurecimiento HTTP', 'Cabeceras activas', 'ERROR', false, e.message);
  }

// 13. CP-22: Prueba de carga concurrente 200 solicitudes (NFR-PERF-1 y NFR-PERF-3 del ERS)
  let mediaMs = 0;
  let p95Ms = 0;
  let maxMs = 0;
  try {
    // Warm-up del pool de conexiones PostgreSQL antes de la medición
    await Promise.all(
      Array.from({ length: 5 }, () =>
        fetch(`${BASE_URL}/clientes`, {
          headers: { 'Authorization': `Bearer ${tokenAdmin}` }
        })
      )
    );

    const TOTAL_REQ = 200;
    const peticiones = Array.from({ length: TOTAL_REQ }, async () => {
      const t0 = performance.now();
      const r = await fetch(`${BASE_URL}/clientes`, {
        headers: { 'Authorization': `Bearer ${tokenAdmin}` }
      });
      const dur = performance.now() - t0;
      return { status: r.status, dur };
    });

    const respCarga = await Promise.all(peticiones);
    const exitosas = respCarga.filter(r => r.status === 200).length;
    const tiempos = respCarga.map(r => r.dur);
    mediaMs = tiempos.reduce((a, b) => a + b, 0) / tiempos.length;
    p95Ms = calcularPercentil(tiempos, 95);
    maxMs = Math.max(...tiempos);

    const okCarga = exitosas === TOTAL_REQ && mediaMs < 500 && p95Ms < 500;
    registrar(
      'CP-22',
      'Carga concurrente 200 usuarios (NFR-PERF-3)',
      '200/200 HTTP 200, Media < 500 ms, p95 < 500 ms',
      `${exitosas}/${TOTAL_REQ} OK | Media: ${mediaMs.toFixed(2)} ms | p95: ${p95Ms.toFixed(2)} ms | Max: ${maxMs.toFixed(2)} ms`,
      okCarga
    );
  } catch (e) {
    registrar('CP-22', 'Carga concurrente 200 usuarios', '200/200 HTTP 200', 'ERROR', false, e.message);
  }

  const duracionTotalMs = performance.now() - inicioSuite;
  const ahorroPorcentaje = (((TIEMPO_MANUAL_MS - duracionTotalMs) / TIEMPO_MANUAL_MS) * 100).toFixed(2);

  const resumen = {
    fecha: new Date().toISOString(),
    totalCasos: resultados.length,
    aprobados: resultados.length - fallidos,
    fallidos,
    rendimiento: {
      loginMs: Number(latenciaLoginMs.toFixed(2)),
      carga200MediaMs: Number(mediaMs.toFixed(2)),
      carga200P95Ms: Number(p95Ms.toFixed(2)),
      carga200MaxMs: Number(maxMs.toFixed(2))
    },
    eficiencia: {
      tiempoManualEstimadoMs: TIEMPO_MANUAL_MS,
      tiempoAutomatizadoMs: Number(duracionTotalMs.toFixed(2)),
      ahorroTiempoPorcentaje: Number(ahorroPorcentaje)
    },
    resultados
  };

  fs.mkdirSync('evidencias', { recursive: true });
  fs.writeFileSync('evidencias/resultados-eft.json', JSON.stringify(resumen, null, 2));

  const txtLines = [
    `=== REPORTE DE EJECUCIÓN AUTOMATIZADA EFT - SISTEMA ATLAS ===`,
    `Fecha: ${resumen.fecha}`,
    `Casos ejecutados: ${resumen.totalCasos} | Aprobados: ${resumen.aprobados} | Fallidos: ${resumen.fallidos}`,
    `Rendimiento Login: ${resumen.rendimiento.loginMs} ms`,
    `Carga 200 concurrentes -> Media: ${resumen.rendimiento.carga200MediaMs} ms | p95: ${resumen.rendimiento.carga200P95Ms} ms | Máx: ${resumen.rendimiento.carga200MaxMs} ms`,
    `Eficiencia -> Manual: 24 min (1.440.000 ms) vs Automatizado: ${(duracionTotalMs / 1000).toFixed(2)} s (${resumen.eficiencia.ahorroTiempoPorcentaje}% ahorro de tiempo)`,
    `-------------------------------------------------------------`,
    ...resultados.map(r => `${r.id} | ${r.estado} | ${r.nombre} | Esperado: ${r.esperado} | Obtenido: ${r.obtenido}`)
  ];
  fs.writeFileSync('evidencias/pruebas-automatizadas.txt', txtLines.join('\n'));

  console.log('\n' + txtLines.join('\n'));
  if (fallidos > 0) process.exit(1);
}

ejecutarSuite();