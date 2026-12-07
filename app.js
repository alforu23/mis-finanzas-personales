import { instalarFinanzas } from './finanzas-v1.js?v=1.0.0';

// =========================================
// MIS FINANZAS PERSONALES
// Version 1.0.0
// Autenticacion y movimientos financieros
// =========================================

import { createClient } from
    "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm";

import {
    SUPABASE_URL,
    SUPABASE_KEY
} from "./config.js";

const supabase = createClient(
    SUPABASE_URL,
    SUPABASE_KEY,
    {
        auth: {
            persistSession: true,
            autoRefreshToken: true
        }
    }
);

// =========================================
// CONFIGURACION GENERAL
// =========================================

const $ = (id) => document.getElementById(id);

const formatoCLP = new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0
});

let usuarioActual = null;
let movimientos = [];
let categorias = [];
let cuentas = [];
let operacionEnCurso = false;
let consultaActual = 0;
let versionSesion = 0;
let periodoCargado = null;

function moneda(monto) {
    return formatoCLP.format(Number(monto));
}

function fechaChile() {
    const partes = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Santiago",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());

    const anio = partes.find(p => p.type === "year").value;
    const mes = partes.find(p => p.type === "month").value;
    const dia = partes.find(p => p.type === "day").value;

    return `${anio}-${mes}-${dia}`;
}

function fechaVisible(fecha) {
    if (!fecha) return "—";

    const [anio, mes, dia] = fecha.split("-");

    return `${dia}/${mes}/${anio}`;
}

function elemento(etiqueta, texto, clase) {
    const nodo = document.createElement(etiqueta);

    if (texto !== undefined) {
        nodo.textContent = texto;
    }

    if (clase) {
        nodo.className = clase;
    }

    return nodo;
}

// =========================================
// ELEMENTOS DE LA INTERFAZ
// =========================================

const loginScreen = $("login-screen");
const appScreen = $("app-screen");
const loginForm = $("login-form");
const loginButton = $("login-button");
const loginMessage = $("login-message");
const logoutButton = $("logout-button");

const periodo = $("periodo");
const filtroPeriodo = $("filtro-periodo");

const formMovimiento = $("form-movimiento");
const panelFormulario = $("panel-formulario-movimiento");
const nuevoMovimiento = $("nuevo-movimiento");
const guardarMovimiento = $("guardar-movimiento");
const cancelarMovimiento = $("cancelar-movimiento");

const finanzas = instalarFinanzas({supabase, sesion: () => usuarioActual, hoy: fechaChile});

periodo.value = fechaChile().slice(0, 7);
filtroPeriodo.value = periodo.value;

// =========================================
// NAVEGACION
// =========================================

function mostrarPagina(nombre) {
    document.querySelectorAll(".page").forEach(pagina => {
        pagina.hidden = pagina.id !== nombre;
    });

    void finanzas.abrir(nombre);

    document.querySelectorAll("[data-page]").forEach(boton => {
        boton.classList.toggle(
            "active",
            boton.dataset.page === nombre
        );
    });
}

document.querySelectorAll("[data-page]").forEach(boton => {
    boton.addEventListener("click", () => {
        mostrarPagina(boton.dataset.page);

        if (
            boton.dataset.page === "inicio" ||
            boton.dataset.page === "movimientos"
        ) {
            cargarMovimientos();
        }
    });
});

// =========================================
// CONTROL DE PANTALLAS Y SESION
// =========================================

function limpiarDatosPrivados() {
    finanzas.limpiar();
    consultaActual++;
    movimientos = [];
    categorias = [];
    cuentas = [];
    periodoCargado = null;

    formMovimiento.reset();
    $("movimiento-id").value = "";
    panelFormulario.hidden = true;

    $("movimiento-categoria").replaceChildren(
        new Option("Sin categoría", "")
    );

    $("movimiento-cuenta").replaceChildren(
        new Option("Sin cuenta asignada", "")
    );

    $("lista-movimientos").replaceChildren();
    $("ultimos-movimientos").replaceChildren();
    $("proximos-vencimientos").replaceChildren();
    $("grafico-financiero").replaceChildren();

    $("cantidad-movimientos").textContent = "";
    $("mensaje-movimiento").textContent = "";

    limpiarIndicadores();

    nuevoMovimiento.disabled = true;
    guardarMovimiento.disabled = true;
}

function mostrarLogin() {
    appScreen.hidden = true;
    loginScreen.hidden = false;
    loginButton.disabled = false;

    loginMessage.textContent =
        "Ingresa tus credenciales.";
}

function mostrarAplicacion() {
    loginScreen.hidden = true;
    appScreen.hidden = false;

    loginForm.reset();

    mostrarPagina("inicio");
}

function aplicarSesion(sesion) {
    const nuevoUsuario = sesion?.user || null;

    if (!nuevoUsuario) {
        versionSesion++;
        usuarioActual = null;
        limpiarDatosPrivados();
        mostrarLogin();
        return;
    }

    if (usuarioActual?.id === nuevoUsuario.id) {
        usuarioActual = nuevoUsuario;
        return;
    }

    versionSesion++;
    limpiarDatosPrivados();

    usuarioActual = nuevoUsuario;

    mostrarAplicacion();

    const version = versionSesion;

    setTimeout(async () => {
        if (version !== versionSesion) return;

        await cargarCatalogos();

        if (version !== versionSesion) return;

        await cargarMovimientos();
    }, 0);
}

// =========================================
// INICIO DE SESION
// =========================================

loginForm.addEventListener("submit", async event => {
    event.preventDefault();

    loginButton.disabled = true;

    loginMessage.textContent =
        "Verificando credenciales...";

    const email = $("email").value.trim();
    const password = $("password").value;

    try {
        const { data, error } =
            await supabase.auth.signInWithPassword({
                email,
                password
            });

        if (error || !data.session) {
            loginMessage.textContent =
                "No se pudo iniciar sesión. Verifica tus credenciales.";

            return;
        }

        aplicarSesion(data.session);

    } catch {
        loginMessage.textContent =
            "Error de conexión. Intenta nuevamente.";

    } finally {
        loginButton.disabled = false;
    }
});

// =========================================
// CIERRE DE SESION
// =========================================

logoutButton.addEventListener("click", async () => {
    if (operacionEnCurso) return;

    logoutButton.disabled = true;

    try {
        const { error } = await supabase.auth.signOut();

        if (error) throw error;

        aplicarSesion(null);

    } catch {
        alert("No se pudo cerrar la sesión.");

    } finally {
        logoutButton.disabled = false;
    }
});

supabase.auth.onAuthStateChange((evento, sesion) => {
    aplicarSesion(sesion);
});

// =========================================
// CATEGORIAS Y CUENTAS
// =========================================

async function cargarCatalogos() {
    if (!usuarioActual) return;

    const version = versionSesion;
    const uid = usuarioActual.id;

    try {
        const resultados = await Promise.all([
            supabase
                .from("categorias")
                .select("id,nombre,tipo,activa")
                .eq("user_id", uid)
                .order("nombre"),

            supabase
                .from("cuentas")
                .select("id,nombre,activa")
                .eq("user_id", uid)
                .order("nombre")
        ]);

        if (version !== versionSesion) return;

        if (resultados[0].error) {
            throw resultados[0].error;
        }

        if (resultados[1].error) {
            throw resultados[1].error;
        }

        categorias = resultados[0].data || [];
        cuentas = resultados[1].data || [];

        actualizarCategorias();
        actualizarCuentas();

    } catch {
        if (version !== versionSesion) return;

        categorias = [];
        cuentas = [];

        actualizarCategorias();
        actualizarCuentas();

        alert(
            "No fue posible cargar las cuentas y categorías."
        );
    }
}

function actualizarCategorias(seleccion = "") {
    const selector = $("movimiento-categoria");
    const tipo = $("movimiento-tipo").value;

    selector.replaceChildren(
        new Option("Sin categoría", "")
    );

    categorias
        .filter(c => c.tipo === tipo)
        .filter(c => c.activa || c.id === seleccion)
        .forEach(c => {
            selector.add(
                new Option(c.nombre, c.id)
            );
        });

    selector.value = seleccion;
}

function actualizarCuentas(seleccion = "") {
    const selector = $("movimiento-cuenta");

    selector.replaceChildren(
        new Option("Sin cuenta asignada", "")
    );

    cuentas
        .filter(c => c.activa || c.id === seleccion)
        .forEach(c => {
            selector.add(
                new Option(c.nombre, c.id)
            );
        });

    selector.value = seleccion;
}

$("movimiento-tipo").addEventListener("change", () => {
    actualizarCategorias();
});

// =========================================
// CONSULTA DE MOVIMIENTOS
// =========================================

function limitesPeriodo(valor) {
    const [anio, mes] = valor.split("-").map(Number);

    const siguienteAnio = mes === 12
        ? anio + 1
        : anio;

    const siguienteMes = mes === 12
        ? 1
        : mes + 1;

    return {
        inicio: `${valor}-01`,
        fin: `${siguienteAnio}-${String(
            siguienteMes
        ).padStart(2, "0")}-01`
    };
}

async function cargarMovimientos() {
    if (!usuarioActual) return;

    const consulta = ++consultaActual;
    const version = versionSesion;
    const uid = usuarioActual.id;

    const valor = periodo.value;

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(valor)) {
        return;
    }

    const { inicio, fin } = limitesPeriodo(valor);

    periodoCargado = null;
    movimientos = [];

    limpiarIndicadores();

    $("lista-movimientos").textContent =
        "Cargando movimientos...";

    $("cantidad-movimientos").textContent = "";
    $("ultimos-movimientos").textContent = "Cargando...";
    $("proximos-vencimientos").textContent = "Cargando...";
    $("grafico-financiero").textContent = "Cargando...";

    nuevoMovimiento.disabled = true;

    try {
        const registros = [];
        const tamanoPagina = 500;

        for (let desde = 0; ; desde += tamanoPagina) {
            const { data, error } = await supabase
                .from("movimientos")
                .select(
                    "id,tipo,descripcion,monto,fecha," +
                    "estado,fecha_vencimiento," +
                    "observaciones,cuenta_id,categoria_id"
                )
                .eq("user_id", uid)
                .gte("fecha", inicio)
                .lt("fecha", fin)
                .order("fecha", { ascending: false })
                .order("id", { ascending: true })
                .range(desde, desde + tamanoPagina - 1);

            if (
                consulta !== consultaActual ||
                version !== versionSesion
            ) return;

            if (error) throw error;

            registros.push(...(data || []));

            if (!data || data.length < tamanoPagina) {
                break;
            }
        }

        movimientos = registros;
        periodoCargado = valor;

        actualizarResumen();
        renderizarMovimientos();
        renderizarUltimosMovimientos();
        renderizarVencimientos();
        renderizarGrafico();

    } catch {
        if (
            consulta !== consultaActual ||
            version !== versionSesion
        ) return;

        $("lista-movimientos").textContent =
            "No se pudieron cargar los movimientos.";

        $("ultimos-movimientos").textContent =
            "Información no disponible.";

        $("proximos-vencimientos").textContent =
            "Información no disponible.";

        $("grafico-financiero").textContent =
            "Información no disponible.";

    } finally {
        if (
            consulta === consultaActual &&
            version === versionSesion
        ) {
            nuevoMovimiento.disabled = operacionEnCurso;
        }
    }
}

// =========================================
// FORMULARIO DE MOVIMIENTOS
// =========================================

function mostrarMensaje(texto, error = false) {
    const mensaje = $("mensaje-movimiento");

    mensaje.textContent = texto;

    mensaje.className = error
        ? "message-error"
        : "message-success";
}

function abrirFormulario(movimiento = null) {
    if (!usuarioActual || operacionEnCurso) return;

    formMovimiento.reset();

    $("movimiento-id").value =
        movimiento?.id || "";

    $("titulo-formulario-movimiento").textContent =
        movimiento
            ? "Editar movimiento"
            : "Registrar movimiento";

    $("movimiento-tipo").value =
        movimiento?.tipo || "gasto";

    $("movimiento-estado").value =
        movimiento?.estado || "proyectado";

    $("movimiento-descripcion").value =
        movimiento?.descripcion || "";

    $("movimiento-monto").value =
        movimiento?.monto || "";

    $("movimiento-fecha").value =
        movimiento?.fecha ||
        (
            periodo.value === fechaChile().slice(0, 7)
                ? fechaChile()
                : `${periodo.value}-01`
        );

    $("movimiento-vencimiento").value =
        movimiento?.fecha_vencimiento || "";

    $("movimiento-observaciones").value =
        movimiento?.observaciones || "";

    actualizarCategorias(
        movimiento?.categoria_id || ""
    );

    actualizarCuentas(
        movimiento?.cuenta_id || ""
    );

    mostrarMensaje("");

    panelFormulario.hidden = false;
    guardarMovimiento.disabled = false;

    panelFormulario.scrollIntoView({
        block: "start"
    });
}

function cerrarFormulario() {
    formMovimiento.reset();
    $("movimiento-id").value = "";
    panelFormulario.hidden = true;
    guardarMovimiento.disabled = true;
    mostrarMensaje("");
}

nuevoMovimiento.addEventListener("click", () => {
    abrirFormulario();
});

cancelarMovimiento.addEventListener("click", () => {
    if (!operacionEnCurso) {
        cerrarFormulario();
    }
});

// =========================================
// CONTROL DE OPERACIONES
// =========================================

function bloquearOperacion(bloquear) {
    operacionEnCurso = bloquear;

    guardarMovimiento.disabled =
        bloquear || panelFormulario.hidden;

    nuevoMovimiento.disabled = bloquear;
    cancelarMovimiento.disabled = bloquear;
    logoutButton.disabled = bloquear;

    document.querySelectorAll(
        ".button-edit, .button-delete"
    ).forEach(boton => {
        boton.disabled = bloquear;
    });

    formMovimiento.querySelectorAll(
        "input, select, textarea"
    ).forEach(campo => {
        campo.disabled = bloquear;
    });
}

// =========================================
// GUARDAR Y EDITAR MOVIMIENTOS
// =========================================

formMovimiento.addEventListener("submit", async event => {
    event.preventDefault();

    if (!usuarioActual || operacionEnCurso) return;

    const version = versionSesion;
    const uid = usuarioActual.id;
    const id = $("movimiento-id").value;

    const descripcion =
        $("movimiento-descripcion").value.trim();

    const monto = Number(
        $("movimiento-monto").value
    );

    if (
        !descripcion ||
        !Number.isSafeInteger(monto) ||
        monto <= 0 ||
        monto > 999999999999
    ) {
        mostrarMensaje(
            "Ingresa una descripción y un monto válido.",
            true
        );

        return;
    }

    const registro = {
        user_id: uid,
        tipo: $("movimiento-tipo").value,
        descripcion: descripcion,
        monto: monto,
        fecha: $("movimiento-fecha").value,
        estado: $("movimiento-estado").value,
        categoria_id:
            $("movimiento-categoria").value || null,
        cuenta_id:
            $("movimiento-cuenta").value || null,
        fecha_vencimiento:
            $("movimiento-vencimiento").value || null,
        observaciones:
            $("movimiento-observaciones").value.trim() || null
    };

    if (!registro.fecha) {
        mostrarMensaje("Selecciona una fecha.", true);
        return;
    }

    bloquearOperacion(true);
    mostrarMensaje("Guardando movimiento...");

    try {
        let resultado;

        if (id) {
            resultado = await supabase
                .from("movimientos")
                .update(registro)
                .eq("id", id)
                .eq("user_id", uid)
                .select("id")
                .single();

        } else {
            resultado = await supabase
                .from("movimientos")
                .insert(registro)
                .select("id")
                .single();
        }

        if (version !== versionSesion) return;

        if (resultado.error || !resultado.data) {
            throw resultado.error ||
                new Error("Registro no confirmado");
        }

        const mesRegistro = registro.fecha.slice(0, 7);

        periodo.value = mesRegistro;
        filtroPeriodo.value = mesRegistro;

        $("filtro-tipo").value = "";
        $("filtro-estado").value = "";
        $("filtro-busqueda").value = "";

        cerrarFormulario();

        await cargarMovimientos();

        if (version !== versionSesion) return;

        alert(
            id
                ? "Movimiento actualizado correctamente."
                : "Movimiento guardado correctamente."
        );

    } catch {
        if (version !== versionSesion) return;

        mostrarMensaje(
            "No se pudo confirmar el guardado. " +
            "Revisa el listado antes de volver a intentar.",
            true
        );

    } finally {
        bloquearOperacion(false);

        if (!usuarioActual) {
            nuevoMovimiento.disabled = true;
            guardarMovimiento.disabled = true;
        }
    }
});

// =========================================
// ELIMINAR MOVIMIENTOS
// =========================================

async function eliminarMovimiento(movimiento) {
    if (!usuarioActual || operacionEnCurso) return;

    const confirmar = confirm(
        `¿Eliminar "${movimiento.descripcion}" ` +
        `por ${moneda(movimiento.monto)}?\n\n` +
        "Esta acción no se puede deshacer."
    );

    if (!confirmar) return;

    const version = versionSesion;
    const uid = usuarioActual.id;

    bloquearOperacion(true);

    try {
        const { data, error } = await supabase
            .from("movimientos")
            .delete()
            .eq("id", movimiento.id)
            .eq("user_id", uid)
            .select("id")
            .single();

        if (version !== versionSesion) return;

        if (error || !data) {
            throw error ||
                new Error("Eliminación no confirmada");
        }

        if ($("movimiento-id").value === movimiento.id) {
            cerrarFormulario();
        }

        await cargarMovimientos();

        if (version !== versionSesion) return;

        alert("Movimiento eliminado correctamente.");

    } catch {
        if (version !== versionSesion) return;

        alert(
            "No se pudo confirmar la eliminación. " +
            "Actualiza el listado."
        );

    } finally {
        bloquearOperacion(false);

        if (!usuarioActual) {
            nuevoMovimiento.disabled = true;
            guardarMovimiento.disabled = true;
        }
    }
}

// =========================================
// FILTROS
// =========================================

function cambiarPeriodo(valor) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(valor)) {
        return;
    }

    periodo.value = valor;
    filtroPeriodo.value = valor;

    cargarMovimientos();
}

periodo.addEventListener("change", () => {
    cambiarPeriodo(periodo.value);
});

filtroPeriodo.addEventListener("change", () => {
    cambiarPeriodo(filtroPeriodo.value);
});

$("filtro-tipo").addEventListener(
    "change",
    renderizarMovimientos
);

$("filtro-estado").addEventListener(
    "change",
    renderizarMovimientos
);

$("filtro-busqueda").addEventListener(
    "input",
    renderizarMovimientos
);

// =========================================
// LISTADO DE MOVIMIENTOS
// =========================================

function renderizarMovimientos() {
    if (periodoCargado !== periodo.value) return;

    const contenedor = $("lista-movimientos");

    const tipo = $("filtro-tipo").value;
    const estado = $("filtro-estado").value;

    const busqueda = $("filtro-busqueda")
        .value.trim().toLowerCase();

    const filtrados = movimientos.filter(m => {
        return (
            (!tipo || m.tipo === tipo) &&
            (!estado || m.estado === estado) &&
            (
                !busqueda ||
                m.descripcion.toLowerCase().includes(busqueda)
            )
        );
    });

    $("cantidad-movimientos").textContent =
        `${filtrados.length} movimiento(s) encontrado(s).`;

    contenedor.replaceChildren();

    if (!filtrados.length) {
        contenedor.append(
            elemento(
                "div",
                "No hay movimientos para los filtros seleccionados.",
                "empty-state"
            )
        );

        return;
    }

    const tabla = elemento(
        "table",
        undefined,
        "movement-table"
    );

    const encabezado = document.createElement("thead");
    const filaEncabezado = document.createElement("tr");

    [
        "Fecha",
        "Descripción",
        "Tipo",
        "Monto",
        "Estado",
        "Acciones"
    ].forEach(texto => {
        const celda = elemento("th", texto);
        celda.scope = "col";
        filaEncabezado.append(celda);
    });

    encabezado.append(filaEncabezado);
    tabla.append(encabezado);

    const cuerpo = document.createElement("tbody");

    filtrados.forEach(m => {
        const fila = document.createElement("tr");

        fila.append(
            elemento("td", fechaVisible(m.fecha)),
            elemento("td", m.descripcion),
            elemento(
                "td",
                m.tipo === "ingreso" ? "Ingreso" : "Gasto"
            )
        );

        const claseMonto = m.tipo === "ingreso"
            ? "amount-income"
            : "amount-expense";

        fila.append(
            elemento(
                "td",
                moneda(m.monto),
                claseMonto
            )
        );

        const celdaEstado = document.createElement("td");

        const etiqueta = elemento(
            "span",
            m.estado === "confirmado"
                ? "Confirmado"
                : "Proyectado",
            `status-badge status-${m.estado}`
        );

        celdaEstado.append(etiqueta);
        fila.append(celdaEstado);

        const celdaAcciones = document.createElement("td");

        const acciones = elemento(
            "div",
            undefined,
            "movement-actions"
        );

        const editar = elemento(
            "button",
            "Editar",
            "button-edit"
        );

        editar.type = "button";
        editar.disabled = operacionEnCurso;

        editar.addEventListener("click", () => {
            abrirFormulario(m);
        });

        const eliminar = elemento(
            "button",
            "Eliminar",
            "button-delete"
        );

        eliminar.type = "button";
        eliminar.disabled = operacionEnCurso;

        eliminar.addEventListener("click", () => {
            eliminarMovimiento(m);
        });

        acciones.append(editar, eliminar);
        celdaAcciones.append(acciones);
        fila.append(celdaAcciones);

        cuerpo.append(fila);
    });

    tabla.append(cuerpo);
    contenedor.append(tabla);
}

// =========================================
// RESUMEN FINANCIERO
// =========================================

function limpiarIndicadores() {
    [
        "balance-disponible",
        "ingresos-confirmados",
        "ingresos-proyectados",
        "gastos-realizados",
        "gastos-pendientes",
        "saldo-proyectado",
        "deuda-total",
        "ahorros-totales"
    ].forEach(id => {
        $(id).textContent = "—";
    });
}

function calcularTotales() {
    let ingresosConfirmados = 0;
    let ingresosProyectados = 0;
    let gastosRealizados = 0;
    let gastosPendientes = 0;

    movimientos.forEach(m => {
        const monto = Number(m.monto);

        if (m.tipo === "ingreso") {
            if (m.estado === "confirmado") {
                ingresosConfirmados += monto;
            } else {
                ingresosProyectados += monto;
            }
        }

        if (m.tipo === "gasto") {
            if (m.estado === "confirmado") {
                gastosRealizados += monto;
            } else {
                gastosPendientes += monto;
            }
        }
    });

    return {
        ingresosConfirmados,
        ingresosProyectados,
        gastosRealizados,
        gastosPendientes
    };
}

function actualizarResumen() {
    const t = calcularTotales();

    const balance =
        t.ingresosConfirmados -
        t.gastosRealizados;

    const proyectado =
        balance +
        t.ingresosProyectados -
        t.gastosPendientes;

    $("balance-disponible")
        .previousElementSibling.textContent =
        "Balance del período";

    $("balance-disponible").textContent =
        moneda(balance);

    $("ingresos-confirmados").textContent =
        moneda(t.ingresosConfirmados);

    $("ingresos-proyectados").textContent =
        moneda(t.ingresosProyectados);

    $("gastos-realizados").textContent =
        moneda(t.gastosRealizados);

    $("gastos-pendientes").textContent =
        moneda(t.gastosPendientes);

    $("saldo-proyectado").textContent =
        moneda(proyectado);

    finanzas.indicadores();
}

// =========================================
// ULTIMOS MOVIMIENTOS
// =========================================

function renderizarUltimosMovimientos() {
    const contenedor = $("ultimos-movimientos");

    contenedor.replaceChildren();

    if (!movimientos.length) {
        contenedor.append(
            elemento(
                "p",
                "No hay movimientos registrados en este período.",
                "muted"
            )
        );

        return;
    }

    const lista = document.createElement("ul");

    movimientos.slice(0, 5).forEach(m => {
        const item = elemento(
            "li",
            `${fechaVisible(m.fecha)} · ` +
            `${m.descripcion} · ` +
            `${moneda(m.monto)} · ${m.estado}`
        );

        item.style.marginBottom = "10px";

        lista.append(item);
    });

    contenedor.append(lista);
}

// =========================================
// VENCIMIENTOS DEL PERIODO
// =========================================

function renderizarVencimientos() {
    const contenedor = $("proximos-vencimientos");

    contenedor.replaceChildren();

    const pendientes = movimientos
        .filter(m =>
            m.tipo === "gasto" &&
            m.estado === "proyectado" &&
            m.fecha_vencimiento
        )
        .sort((a, b) =>
            a.fecha_vencimiento.localeCompare(
                b.fecha_vencimiento
            )
        );

    contenedor.append(
        elemento(
            "p",
            "Vencimientos de los movimientos del período seleccionado.",
            "muted"
        )
    );

    if (!pendientes.length) {
        contenedor.append(
            elemento(
                "p",
                "No hay vencimientos pendientes.",
                "muted"
            )
        );

        return;
    }

    const lista = document.createElement("ul");

    pendientes.slice(0, 10).forEach(m => {
        const vencido =
            m.fecha_vencimiento < fechaChile();

        const item = elemento(
            "li",
            `${fechaVisible(m.fecha_vencimiento)} · ` +
            `${m.descripcion} · ` +
            `${moneda(m.monto)}` +
            (vencido ? " · Vencido" : "")
        );

        item.style.marginBottom = "10px";

        if (vencido) {
            item.style.color = "var(--expense)";
        }

        lista.append(item);
    });

    contenedor.append(lista);
}

// =========================================
// GRAFICO FINANCIERO
// =========================================

function renderizarGrafico() {
    const contenedor = $("grafico-financiero");

    contenedor.replaceChildren();

    const t = calcularTotales();

    const datos = [
        {
            nombre: "Ingresos confirmados",
            monto: t.ingresosConfirmados,
            color: "#16a34a"
        },
        {
            nombre: "Ingresos proyectados",
            monto: t.ingresosProyectados,
            color: "#2563eb"
        },
        {
            nombre: "Gastos realizados",
            monto: t.gastosRealizados,
            color: "#dc2626"
        },
        {
            nombre: "Gastos pendientes",
            monto: t.gastosPendientes,
            color: "#d97706"
        }
    ];

    const maximo = Math.max(
        1,
        ...datos.map(d => d.monto)
    );

    datos.forEach(dato => {
        const bloque = document.createElement("div");

        bloque.style.marginBottom = "18px";

        const texto = elemento(
            "p",
            `${dato.nombre}: ${moneda(dato.monto)}`
        );

        texto.style.fontSize = "14px";
        texto.style.marginBottom = "6px";

        const fondo = document.createElement("div");

        fondo.style.height = "18px";
        fondo.style.background = "#e2e8f0";
        fondo.style.borderRadius = "8px";
        fondo.style.overflow = "hidden";

        const barra = document.createElement("div");

        barra.style.height = "100%";
        barra.style.width =
            `${dato.monto / maximo * 100}%`;

        barra.style.background = dato.color;
        barra.style.borderRadius = "8px";

        fondo.append(barra);
        bloque.append(texto, fondo);
        contenedor.append(bloque);
    });
}

// =========================================
// ACTUALIZACION AL VOLVER A LA APLICACION
// =========================================

document.addEventListener("visibilitychange", () => {
    if (
        !document.hidden &&
        usuarioActual &&
        !operacionEnCurso
    ) {
        cargarMovimientos();
    }
});

// =========================================
// FIN DEL ARCHIVO
// MIS FINANZAS PERSONALES
// VERSION 0.8.0
// =========================================

 // =========================================
 // VERSION 0.9.0
 // FECHA INICIAL DE CUENTAS FINANCIERAS
 // =========================================

function prepararFechaInicialCuenta() {
    const formulario = document.getElementById("form-cuenta");
    const campoSaldo = document.getElementById("cuenta-saldo-inicial");

    if (!formulario || !campoSaldo) return;

    if (document.getElementById("cuenta-fecha-inicial")) return;

    const contenedor = document.createElement("div");
    contenedor.className = "form-field";

    const etiqueta = document.createElement("label");
    etiqueta.htmlFor = "cuenta-fecha-inicial";
    etiqueta.textContent = "Fecha del saldo inicial";

    const campo = document.createElement("input");
    campo.type = "date";
    campo.id = "cuenta-fecha-inicial";
    campo.required = true;
    campo.value = fechaChile();

    const ayuda = document.createElement("p");
    ayuda.className = "muted";
    ayuda.textContent =
        "Los movimientos anteriores a esta fecha no se sumarán al saldo inicial.";

    contenedor.append(etiqueta, campo, ayuda);

    campoSaldo.closest(".form-field").after(contenedor);
}

prepararFechaInicialCuenta();

 // =========================================
 // VERSION 0.9.0
 // GUARDAR CUENTAS FINANCIERAS
 // =========================================

const formCuenta = $("form-cuenta");

formCuenta.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!usuarioActual || operacionEnCurso) return;

    const id = $("cuenta-id").value;

    const nombre = $("cuenta-nombre").value.trim();
    const tipo = $("cuenta-tipo").value;
    const saldo = Number($("cuenta-saldo-inicial").value);
    const activa = $("cuenta-activa").value === "true";
    const fechaInicial = $("cuenta-fecha-inicial").value;

    if (
        !nombre ||
        !fechaInicial ||
        !Number.isSafeInteger(saldo)
    ) {
        $("mensaje-cuenta").textContent =
            "Revisa los datos ingresados.";
        return;
    }

    const registro = {
        user_id: usuarioActual.id,
        nombre,
        tipo,
        saldo_inicial: saldo,
        fecha_saldo_inicial: fechaInicial,
        activa
    };

    $("guardar-cuenta").disabled = true;
    $("mensaje-cuenta").textContent = "Guardando cuenta...";

    try {
        let resultado;

        if (id) {
            resultado = await supabase
                .from("cuentas")
                .update(registro)
                .eq("id", id)
                .eq("user_id", usuarioActual.id)
                .select("id")
                .single();
        } else {
            resultado = await supabase
                .from("cuentas")
                .insert(registro)
                .select("id")
                .single();
        }

        if (resultado.error) throw resultado.error;

        
        // El guardado ya fue confirmado por Supabase.
        // Actualizar el listado sin repetir la operación.
        try {
            await cargarCuentasFinancieras();
        } catch (errorActualizacion) {
            console.error(
                "Error al actualizar el listado:",
                errorActualizacion
            );
        }

        
        // Cerrar y limpiar el formulario.
        cerrarFormularioCuenta();

        // Confirmar la operación.
        alert(
            id
                ? "Cuenta actualizada correctamente."
                : "Cuenta registrada correctamente."
        );


    } catch (error) {
        console.error("Error al guardar cuenta:", error);

        $("mensaje-cuenta").textContent =
            "No se pudo guardar la cuenta.";

    } finally {
        $("guardar-cuenta").disabled = false;
    }
});

 // =========================================
 // VERSION 0.9.0
 // FORMULARIO DE CUENTAS FINANCIERAS
 // =========================================

const nuevaCuenta = $("nueva-cuenta");
const panelCuenta = $("panel-formulario-cuenta");
const guardarCuenta = $("guardar-cuenta");
const cancelarCuenta = $("cancelar-cuenta");

function abrirFormularioCuenta(cuenta = null) {
    if (!usuarioActual || operacionEnCurso) return;

    formCuenta.reset();

    $("cuenta-id").value = cuenta?.id || "";
    $("cuenta-nombre").value = cuenta?.nombre || "";
    $("cuenta-tipo").value = cuenta?.tipo || "vista";

    $("cuenta-saldo-inicial").value =
        cuenta?.saldo_inicial ?? 0;

    $("cuenta-activa").value =
        cuenta?.activa === false ? "false" : "true";

    $("cuenta-fecha-inicial").value =
        cuenta?.fecha_saldo_inicial || fechaChile();

    $("titulo-formulario-cuenta").textContent =
        cuenta ? "Editar cuenta" : "Registrar cuenta";

    $("mensaje-cuenta").textContent = "";

    panelCuenta.hidden = false;
    guardarCuenta.disabled = false;

    panelCuenta.scrollIntoView({
        block: "start"
    });
}

function cerrarFormularioCuenta() {
    formCuenta.reset();
    $("cuenta-id").value = "";
    panelCuenta.hidden = true;
    guardarCuenta.disabled = true;
    $("mensaje-cuenta").textContent = "";
}

nuevaCuenta.addEventListener("click", () => {
    abrirFormularioCuenta();
});

cancelarCuenta.addEventListener("click", () => {
    if (!operacionEnCurso) {
        cerrarFormularioCuenta();
    }
});

// Habilitar el botón cuando exista una sesión activa.

function habilitarModuloCuentas() {
    nuevaCuenta.disabled =
        !usuarioActual || operacionEnCurso;
}

const observadorCuentas = new MutationObserver(() => {
    habilitarModuloCuentas();
});

observadorCuentas.observe(appScreen, {
    attributes: true,
    attributeFilter: ["hidden"]
});

habilitarModuloCuentas();

 // =========================================
 // VERSION 0.9.0
 // CARGAR CUENTAS FINANCIERAS
 // =========================================

let consultaCuentasActual = 0;
let movimientosParaSaldos = [];

async function cargarCuentasFinancieras() {
    if (!usuarioActual) return;

    const consulta = ++consultaCuentasActual;
    const version = versionSesion;
    const uid = usuarioActual.id;

    const listado = $("lista-cuentas");

    listado.textContent = "Cargando cuentas...";

    try {
        const { data, error } = await supabase
            .from("cuentas")
            .select(
                "id,nombre,entidad,tipo," +
                "saldo_inicial,fecha_saldo_inicial,activa"
            )
            .eq("user_id", uid)
            .order("nombre");

        if (
            consulta !== consultaCuentasActual ||
            version !== versionSesion
        ) return;

        if (error) throw error;

        cuentas = data || [];

const { data: movimientosCuenta, error: errorMovimientos } =
    await supabase
        .from("movimientos")
        .select("cuenta_id,tipo,monto,estado,fecha")
        .eq("user_id", uid)
        .eq("estado", "confirmado");

if (errorMovimientos) throw errorMovimientos;

if (
    consulta !== consultaCuentasActual ||
    version !== versionSesion
) return;

movimientosParaSaldos = movimientosCuenta || [];

        actualizarCuentas();


        aplicarFiltrosCuentas();
actualizarIndicadoresCuentas();


    } catch (error) {
        if (
            consulta !== consultaCuentasActual ||
            version !== versionSesion
        ) return;

        console.error("Error al cargar cuentas:", error);

        listado.textContent =
            "No se pudieron cargar las cuentas financieras.";
    }
}

 // =========================================

 // =========================================
 // VERSION 0.9.0
 // CONEXION Y FILTROS DE CUENTAS
 // =========================================

document.querySelector('[data-page="cuentas"]')
    .addEventListener("click", async () => {
        if (!usuarioActual || operacionEnCurso) return;

        await cargarCuentasFinancieras();

        aplicarFiltrosCuentas();
    });

function aplicarFiltrosCuentas() {
    if (!usuarioActual) return;

    const estado = $("filtro-cuentas-estado").value;

    const busqueda = $("filtro-cuentas-busqueda")
        .value.trim().toLocaleLowerCase("es-CL");

    const filtradas = cuentas.filter(cuenta => {
        const coincideEstado =
            estado === "todas" ||
            (estado === "activas" && cuenta.activa) ||
            (estado === "inactivas" && !cuenta.activa);

        const coincideNombre = cuenta.nombre
            .toLocaleLowerCase("es-CL")
            .includes(busqueda);

        return coincideEstado && coincideNombre;
    });

    const listado = $("lista-cuentas");
    listado.replaceChildren();

    $("cantidad-cuentas").textContent =
        `${filtradas.length} de ${cuentas.length} cuenta(s).`;

    if (!filtradas.length) {
        listado.append(
            elemento(
                "p",
                "No hay cuentas que coincidan con los filtros.",
                "muted"
            )
        );
        return;
    }

    filtradas.forEach(cuenta => {
        const tarjeta = elemento(
            "article",
            undefined,
            "panel"
        );

        tarjeta.append(
            elemento("h3", cuenta.nombre),
            elemento("p", `Tipo: ${cuenta.tipo}`),
            elemento(
                "p",
                `Saldo inicial: ${moneda(cuenta.saldo_inicial)}`
            ),
        
elemento(
    "p",
    `Saldo actual: ${moneda(
        Number(cuenta.saldo_inicial || 0) +
        movimientosParaSaldos
            .filter(m =>
                m.cuenta_id === cuenta.id &&
                m.fecha >= cuenta.fecha_saldo_inicial
            )
            .reduce((total, m) =>
                total + (m.tipo === "ingreso"
                    ? Number(m.monto)
                    : -Number(m.monto)), 0)
    )}`
),
    elemento(
                "p",
                cuenta.activa ? "Activa" : "Inactiva"
            )
        );

        const botonEditar = elemento("button", "Editar cuenta");
        botonEditar.type = "button";
        botonEditar.addEventListener("click", async () => {
            if (!usuarioActual || operacionEnCurso || botonEditar.disabled) return;
            const uid = usuarioActual.id;
            const version = versionSesion;

            const nuevoNombre = prompt("Nombre de la cuenta:", cuenta.nombre);
            if (nuevoNombre === null) return;
            const nombre = nuevoNombre.trim();
            if (!nombre) {
                alert("El nombre no puede estar vacío.");
                return;
            }

            const nuevaEntidad = prompt(
                "Banco o entidad financiera:",
                cuenta.entidad || ""
            );
            if (nuevaEntidad === null) return;
            const entidad = nuevaEntidad.trim();

            const tiposPermitidos = ["vista", "corriente", "ahorro", "efectivo", "otra"];
            const nuevoTipo = prompt(
                "Tipo de cuenta (vista, corriente, ahorro, efectivo u otra):",
                cuenta.tipo
            );
            if (nuevoTipo === null) return;
            const tipo = nuevoTipo.trim().toLowerCase();
            if (!tiposPermitidos.includes(tipo)) {
                alert("Tipo de cuenta no válido.");
                return;
            }

            const nuevoSaldo = prompt(
                "Saldo inicial en pesos chilenos (sin puntos ni comas). " +
                "Cambiarlo recalcula el saldo actual, sin modificar los movimientos.",
                String(cuenta.saldo_inicial ?? 0)
            );
            if (nuevoSaldo === null) return;
            const saldoTexto = nuevoSaldo.trim();
            const saldo_inicial = Number(saldoTexto);
            if (!/^\d+$/.test(saldoTexto) || !Number.isSafeInteger(saldo_inicial)) {
                alert("Ingresa un saldo inicial válido en pesos chilenos, desde 0.");
                return;
            }

            botonEditar.disabled = true;
            try {
                const { data, error } = await supabase
                    .from("cuentas")
                    .update({ nombre, entidad, tipo, saldo_inicial })
                    .eq("id", cuenta.id)
                    .eq("user_id", uid)
                    .select("id")
                    .single();

                if (version !== versionSesion) return;
                if (error || data?.id !== cuenta.id) {
                    alert("No se pudo actualizar la cuenta.");
                    return;
                }

                await cargarCuentasFinancieras();
                if (version === versionSesion) alert("Cuenta actualizada correctamente.");
            } catch {
                if (version === versionSesion) alert("No se pudo confirmar la actualización de la cuenta.");
            } finally {
                botonEditar.disabled = false;
            }
        });
        tarjeta.append(botonEditar);
        listado.append(tarjeta);
    });
}

$("filtro-cuentas-estado").addEventListener(
    "change",
    aplicarFiltrosCuentas
);

$("filtro-cuentas-busqueda").addEventListener(
    "input",
    aplicarFiltrosCuentas
);


function actualizarIndicadoresCuentas() {
    const activas = cuentas.filter(cuenta => cuenta.activa === true);
    const inactivas = cuentas.filter(cuenta => cuenta.activa === false);

    function calcularSaldo(cuenta) {
        let saldo = Number(cuenta.saldo_inicial || 0);

        movimientosParaSaldos.forEach(movimiento => {
            if (
                movimiento.cuenta_id !== cuenta.id ||
                movimiento.fecha < cuenta.fecha_saldo_inicial
            ) return;

            const monto = Number(movimiento.monto || 0);

            if (movimiento.tipo === "ingreso") {
                saldo += monto;
            } else if (movimiento.tipo === "gasto") {
                saldo -= monto;
            }
        });

        return saldo;
    }

    const saldoTotal = activas.reduce(
        (total, cuenta) => total + calcularSaldo(cuenta),
        0
    );

    const saldoAhorros = activas
        .filter(cuenta => cuenta.tipo === "ahorro")
        .reduce(
            (total, cuenta) => total + calcularSaldo(cuenta),
            0
        );

    $("cuentas-saldo-total").textContent = moneda(saldoTotal);
    $("cuentas-total-activas").textContent = activas.length;
    $("cuentas-saldo-ahorros").textContent = moneda(saldoAhorros);
    $("cuentas-total-inactivas").textContent = inactivas.length;
}

