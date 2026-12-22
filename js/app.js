// =========================================================
// MABIJUFIT — APP.JS
// Versão consolidada
// Produtos + Fotos + Estoque + Vendas + Financeiro
// =========================================================

"use strict";


// =========================================================
// ESTADO
// =========================================================

let currentUser = null;
let appInitialized = false;
let sessionGeneration = 0;
let authRevision = 0;
let initializationPromise = null;
let currentSection = "home";

let categoriesCache = [];
let colorsCache = [];
let sizesCache = [];
let productsCache = [];
let variantsCache = [];
let productColorsCache = [];
let productColorsDraft = [];
let selectedProductColor = null;
let productEditRevision = null;
let productSaveUncertain = false;
let removedProductImageIds = [];
let salesCache = [];
let saleItemsBySale = new Map();
let saleItemsState = "idle";
let financeCache = [];

let productImagesCache = {};

let productVariationsDraft = [];
let productPhotosDraft = [];
let productPhotoPreviewUrls = [];

let editingProductId = null;

let saleDraft = [];
let saleProductPickerOpen = false;
let saleVariantSelectionProductId = null;

let currentFinancePeriod = "month";
let stockFilter = "all";
let productFilter = "all";
let financeFilter = "all";
let toastTimer;
let lastFocusedElement = null;
let saleSubmitting = false;
let productSaving = false;
let transactionSaving = false;
let transactionEditTarget = null;
let financeDeleting = false;
let financeDeleteTarget = null;
let saleDetailsRevision = 0;
let currentProfile = null;
let profileLoadPromise = null;
let saleCancelling = false;
let saleCancellationTarget = null;


// =========================================================
// CONFIGURAÇÃO DE FOTOS
// =========================================================

const PRODUCT_IMAGE_MAX_SIZE =
    8 * 1024 * 1024;

const PRODUCT_IMAGE_MAX_DIMENSION =
    1600;

const PRODUCT_IMAGE_INITIAL_QUALITY =
    0.82;


// =========================================================
// HELPERS
// =========================================================

async function fetchAllRows(createQuery) {
    const rows = [];
    const pageSize = 500;
    for (let offset = 0; ;) {
        const { data, error } = await createQuery().order("id").range(offset, offset + pageSize - 1);
        if (error) return { data: null, error };
        rows.push(...(data || []));
        if (!data?.length) return { data: rows, error: null };
        offset += data.length;
    }
}

function sessionClient(userId, generation) {
    const assertSession = () => {
        if (generation !== sessionGeneration || currentUser?.id !== userId) {
            throw new Error("A sessão mudou durante a operação. Confira os registros antes de tentar novamente.");
        }
    };
    return {
        from(table) { assertSession(); return supabaseClient.from(table); },
        async rpc(name, args) { assertSession(); const result = await supabaseClient.rpc(name, args); assertSession(); return result; },
        storage: { from(bucket) { assertSession(); return supabaseClient.storage.from(bucket); } }
    };
}

function showToast(message) {
    const toast = $("appToast");
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}

function selectFilter(containerId, attribute, value) {
    $(containerId).querySelectorAll("button").forEach(button => {
        button.setAttribute("aria-pressed", String(button.dataset[attribute] === value));
    });
}

function setProductPanel(panel) {
    document.querySelectorAll("[data-product-panel]").forEach(element => {
        element.hidden = element.dataset.productPanel !== panel;
    });
    selectFilter("productFormTabs", "productPanelTarget", panel);
    $("productForm").scrollTop = 0;
}

function setSaleStage(stage) {
    document.querySelectorAll("[data-sale-stage]").forEach(element => {
        element.hidden = element.dataset.saleStage !== stage;
    });
    $("saleModalTitle").textContent = CommerceUI.title(stage);
    CommerceUI.syncSaleReceipt();
    $("saleModal").querySelector(".modal-body").scrollTop = 0;
    if (stage === "payment") {
        if ($("saleFormMessage").classList.contains("success")) showMessage("saleFormMessage", "");
        $("saleBackToItems").focus({ preventScroll: true });
    }
}

function syncSalePickerView() {
    $("saleAddProductButton").setAttribute("aria-expanded", String(saleProductPickerOpen));
    $("saleManagementWorkspace").classList.toggle("picking", saleProductPickerOpen);
    $("saleModalTitle").textContent = saleProductPickerOpen ? "Adicionar à venda" : CommerceUI.title();
    $("saleProductSearchInput").hidden = !!saleVariantSelectionProductId;
    $("salePickerTitle").textContent = saleVariantSelectionProductId ? "Escolha cor e tamanho" : "Selecione o produto";
    if (saleProductPickerOpen) $("saleClosePickerButton").focus({ preventScroll: true });
}

function emptyState(title, detail, action, label) {
    return `<div class="empty-state compact"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(detail)}</p>${action ? `<button type="button" class="secondary-button small" data-action="${action}">${escapeHtml(label)}</button>` : ""}</div>`;
}

async function submitAuxiliaryForm(event, save) {
    event.preventDefault();
    const form = event.currentTarget;
    if (form.getAttribute("aria-busy") === "true") return;
    const button = event.submitter || form.querySelector('[type="submit"]');
    form.setAttribute("aria-busy", "true");
    form.inert = true;
    setLoading(button, true);
    try { await save(event); }
    finally { form.removeAttribute("aria-busy"); form.inert = false; setLoading(button, false); }
}

function showRegistration(name) {
    document.querySelectorAll("[data-registration-panel]").forEach(panel => {
        panel.hidden = panel.dataset.registrationPanel !== name;
    });
    selectFilter("registrationFilters", "registration", name);
}

function showDataLoadError() {
    let notice = document.getElementById("dataLoadError");
    if (!notice) {
        notice = document.createElement("p");
        notice.id = "dataLoadError";
        notice.setAttribute("role", "alert");
        document.getElementById("appScreen").prepend(notice);
    }
    notice.textContent = "Não foi possível atualizar todos os dados. Os valores podem estar desatualizados. Verifique sua conexão e atualize a página.";
}

function $(id) {
    return document.getElementById(id);
}


function escapeHtml(value) {

    if (
        value === null ||
        value === undefined
    ) {
        return "";
    }

    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}


function iconSvg(name) {
    const paths = {
        bag: '<path d="M6 8h12l1 13H5L6 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/>',
        camera: '<path d="M4 6h4l2-3h4l2 3h4v15H4Z"/><circle cx="12" cy="13" r="4"/>',
        trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
        receipt: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2ZM9 8h6M9 12h6"/>',
        chart: '<path d="M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7"/>'
    };
    return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.bag}</svg>`;
}


function formatCurrency(value) {

    const number =
        Number(value || 0);

    return number.toLocaleString(
        "pt-BR",
        {
            style: "currency",
            currency: "BRL"
        }
    );
}


function todayISO() {
    return localDateKey(new Date());
}


function localDateKey(
    value
) {

    if (
        typeof value === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(
            value
        )
    ) {
        return value;
    }

    if (value === null || value === undefined || value === "") return "";

    const date =
        value instanceof Date
            ? value
            : new Date(value);

    if (
        Number.isNaN(
            date.getTime()
        )
    ) {
        return "";
    }

    const year =
        date.getFullYear();

    const month =
        String(
            date.getMonth() + 1
        ).padStart(2, "0");

    const day =
        String(
            date.getDate()
        ).padStart(2, "0");

    return `${year}-${month}-${day}`;
}


function parseLocalDate(
    value
) {

    const key =
        localDateKey(value);

    if (!key) {
        return null;
    }

    const [
        year,
        month,
        day
    ] = key
        .split("-")
        .map(Number);

    return new Date(
        year,
        month - 1,
        day
    );
}


function formatLocalDate(
    value
) {

    const date =
        parseLocalDate(value);

    return date
        ? date.toLocaleDateString(
            "pt-BR"
        )
        : "Data não informada";
}


const paymentMethodLabels = {
    pix: "Pix",
    cash: "Dinheiro",
    credit_card: "Cartão de crédito",
    debit_card: "Cartão de débito",
    transfer: "Transferência",
    boleto: "Boleto",
    other: "Outro"
};


function formatLocalDateTime(value) {
    if (!value || /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatLocalDate(value);
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Data não informada" : date.toLocaleString("pt-BR", {
        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"
    });
}


function normalizePaymentMethod(
    value
) {

    const original =
        String(value || "")
            .trim();

    const normalized =
        original
            .normalize("NFD")
            .replace(
                /[\u0300-\u036f]/g,
                ""
            )
            .toLowerCase();

    const aliases = {
        pix: "pix",
        dinheiro: "cash",
        cash: "cash",
        "cartao de credito": "credit_card",
        credit_card: "credit_card",
        "cartao de debito": "debit_card",
        debit_card: "debit_card",
        transferencia: "transfer",
        transfer: "transfer",
        boleto: "boleto",
        outro: "other",
        other: "other"
    };

    return aliases[normalized] ||
        original;
}


function formatPaymentMethod(
    value
) {

    const normalized =
        normalizePaymentMethod(value);

    return paymentMethodLabels[
        normalized
    ] || normalized ||
        "Pagamento não informado";
}


function showMessage(
    elementId,
    message,
    type = "error"
) {

    const element =
        $(elementId);

    if (!element) {
        return;
    }

    element.textContent =
        message || "";

    element.setAttribute(
        "aria-live",
        type === "error"
            ? "assertive"
            : "polite"
    );

    element.className =
        message
            ? `form-message ${type}`
            : "form-message";
}


function setLoading(
    button,
    loading,
    text = "Salvando..."
) {

    if (!button) {
        return;
    }

    if (loading) {

        if (
            !button.dataset.originalText
        ) {
            button.dataset.originalText =
                button.textContent;
        }

        button.disabled =
            true;

        button.textContent =
            text;

    } else {

        button.disabled =
            false;

        if (
            button.dataset.originalText
        ) {

            button.textContent =
                button.dataset.originalText;

            delete button.dataset.originalText;
        }
    }
}


function getAuthErrorMessage(error) {

    const message =
        String(
            error?.message || ""
        ).toLowerCase();

    if (
        message.includes(
            "invalid login credentials"
        ) ||
        message.includes(
            "invalid credentials"
        )
    ) {
        return "E-mail ou senha incorretos.";
    }

    if (
        message.includes(
            "email not confirmed"
        )
    ) {
        return "O e-mail desta conta ainda não foi confirmado.";
    }

    if (
        message.includes(
            "too many requests"
        )
    ) {
        return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
    }

    return (
        "Não foi possível entrar. Verifique sua conexão e tente novamente."
    );
}


function getProductColorImage(productId, groupId) {
    const images = (productImagesCache[productId] || []).filter(i => i.product_color_id === groupId);
    return images.find(i => i.is_color_primary)?.public_url || images[0]?.public_url || "";
}
function getProductMainImage(
    productId
) {

    const images =
        productImagesCache[
            productId
        ] || [];

    const primary =
        images.find(
            image =>
                image.is_primary === true
        );

    return (
        primary?.public_url ||
        images[0]?.public_url ||
        ""
    );
}


function productImageHtml(
    productId,
    className = "product-thumbnail",
    productColorId = undefined
) {

    const groupImages = (productImagesCache[productId] || []).filter(p => p.product_color_id === productColorId);
    const image = productColorId === undefined ? getProductMainImage(productId) :
        (groupImages.find(p => p.is_color_primary)?.public_url || groupImages[0]?.public_url || "");

    if (image) {

        return `
            <img
                class="${className}"
                src="${escapeHtml(image)}"
                alt="Foto do produto"
                loading="lazy"
            >
        `;
    }

    return `
        <span
            class="${className} product-image-placeholder"
            aria-hidden="true"
        >
            <span>${iconSvg("camera")}</span>
        </span>
    `;
}

function productPhotoButtonHtml(productId, className, productColorId = undefined) {
    const photos = (productImagesCache[productId] || []).filter(photo =>
        productColorId === undefined || photo.product_color_id === productColorId);
    const photo = photos.find(item => productColorId === undefined ? item.is_primary : item.is_color_primary) || photos[0];
    if (!photo?.public_url) return productImageHtml(productId, className, productColorId);
    const product = productsCache.find(item => item.id === productId);
    return `<button type="button" class="product-photo-trigger ${className}-button" data-photo-product="${escapeHtml(productId)}" data-photo-id="${escapeHtml(photo.id || "")}"${productColorId !== undefined ? ` data-photo-color="${escapeHtml(productColorId || "")}"` : ""} aria-label="Ampliar foto de ${escapeHtml(product?.name || "produto")}">
        ${productImageHtml(productId, className, productColorId)}<span class="product-photo-hint" aria-hidden="true">Ampliar</span></button>`;
}

function getProductVariants(productId) {
    return getOperationalVariants().filter(v => v.product_id === productId);
}
function getProductTotalStock(productId) {
    return variantsCache.filter(v => v.product_id === productId).reduce((n, v) => n + Number(v.stock_quantity || 0), 0);
}
function getProductColorNames(productId) {
    return productColorsCache.filter(c => c.product_id === productId).map(c => c.colors?.name || "Sem cor");
}

function getProductSizeNames(
    productId
) {

    const names = [];

    getProductVariants(
        productId
    ).forEach(
        variant => {

            const name =
                variant.sizes?.name;

            if (
                name &&
                !names.includes(name)
            ) {
                names.push(name);
            }
        }
    );

    return names;
}


function getStockStatus(
    stock,
    minimum
) {

    stock =
        Number(stock || 0);

    minimum =
        Number(minimum || 0);

    if (
        stock === 0
    ) {

        return {
            className: "zero",
            label: "Sem estoque"
        };
    }

    if (
        minimum > 0 &&
        stock <= minimum
    ) {

        return {
            className: "low",
            label: "Estoque baixo"
        };
    }

    return {
        className: "normal",
        label: "Normal"
    };
}


// =========================================================
// FOTOS DOS PRODUTOS
// =========================================================

function revokeProductPhotoPreviewUrls() {

    productPhotoPreviewUrls.forEach(
        url => {

            try {
                URL.revokeObjectURL(url);
            } catch (error) { console.warn("Falha ao liberar recurso de imagem:", error); }
        }
    );

    productPhotoPreviewUrls = [];
}


function clearProductPhotosDraft() {
    if ($("productCameraInput")) $("productCameraInput").value = "";

    revokeProductPhotoPreviewUrls();

    productPhotosDraft = [];

    const input =
        $("productPhotoInput");

    if (input) {
        input.value = "";
    }

    const preview =
        $("productPhotoPreview");

    if (preview) {
        preview.innerHTML = "";
    }
}


function normalizePhotoPrincipals() {
    if (productPhotosDraft.length && !productPhotosDraft.some(p => p.is_primary)) productPhotosDraft[0].is_primary = true;
    for (const group of productColorsDraft) {
        const photos = productPhotosDraft.filter(p => p.groupKey === group.key);
        if (photos.length && !photos.some(p => p.is_color_primary)) photos[0].is_color_primary = true;
    }
}
function renderProductPhotoPreview() {
    // A capa pode usar uma foto de qualquer cor, sem mudar sua associação.
    const photos = selectedProductColor === null ? productPhotosDraft : productPhotosDraft.filter(p => p.groupKey === selectedProductColor);
    const cover = productPhotosDraft.find(p => p.is_primary);
    $("productCoverPreview").hidden = selectedProductColor !== null;
    $("productCoverPreview").innerHTML = cover
        ? `<img src="${escapeHtml(cover.public_url || cover.preview)}" alt="Capa atual do produto"/><div><strong>Capa atual</strong><small>${cover.groupKey ? escapeHtml(colorDraftName(cover.groupKey)) : "Foto independente"}</small><p>Escolha abaixo uma foto de qualquer cor ou adicione uma nova.</p></div>`
        : '<p>Escolha uma foto das cores ou adicione uma imagem para a capa.</p>';
    $("productPhotoPreview").innerHTML = photos.map((p, index) => `<article class="pc-photo">
        <div class="pc-photo-image"><img src="${escapeHtml(p.public_url || p.preview)}" alt="Foto ${index + 1} · ${escapeHtml(colorDraftName(p.groupKey))}"/>
        ${p.is_primary || p.is_color_primary ? `<span class="pc-photo-badge">${p.is_color_primary ? "★ Principal" : "Capa"}${p.is_primary && p.is_color_primary ? " · Capa" : ""}</span>` : ""}</div>
        <details class="pc-photo-options"><summary aria-label="Opções da foto ${index + 1}">Editar foto</summary><div>
        <button type="button" data-pc-photo="cover" data-key="${p.key}" aria-pressed="${!!p.is_primary}">${p.is_primary ? "✓ Capa do produto" : "Usar como capa"}</button>
        ${p.groupKey ? `<button type="button" data-pc-photo="primary" data-key="${p.key}" aria-pressed="${!!p.is_color_primary}">${p.is_color_primary ? "★ Principal da cor" : "Principal da cor"}</button>` : ""}
        <label>Cor da foto<select data-pc-photo-group="${p.key}"><option value="">Sem associação à cor</option>${productColorsDraft.map(c => `<option value="${c.key}" ${p.groupKey === c.key ? "selected" : ""}>${escapeHtml(colorDraftName(c.key))}</option>`).join("")}</select></label>
        <div class="pc-actions"><button type="button" data-pc-photo="up" data-key="${p.key}" aria-label="Mover foto para antes">↑</button><button type="button" data-pc-photo="down" data-key="${p.key}" aria-label="Mover foto para depois">↓</button><button type="button" data-pc-photo="remove" data-key="${p.key}">Remover</button></div>
        </div></details>
    </article>`).join("") + '<button type="button" class="pc-add-photo" data-pc-source="library" aria-label="Adicionar fotos do aparelho"><span aria-hidden="true">+</span>Adicionar foto</button>';
}
function handleProductPhotoSelection(event) {
    for (const file of Array.from(event.target.files || [])) {
        if (!file.type.startsWith("image/")) { showMessage("productFormMessage", "Selecione somente imagens."); continue; }
        const preview = URL.createObjectURL(file);
        productPhotoPreviewUrls.push(preview);
        productPhotosDraft.push({ key: crypto.randomUUID(), file, preview, groupKey: selectedProductColor,
            is_primary: !productPhotosDraft.length,
            is_color_primary: !!selectedProductColor && !productPhotosDraft.some(p => p.groupKey === selectedProductColor) });
    }
    event.target.value = "";
    renderProductColorEditor();
}

async function loadImageForOptimization(
    file
) {

    if (
        typeof createImageBitmap ===
        "function"
    ) {

        try {

            const bitmap =
                await createImageBitmap(
                    file,
                    {
                        imageOrientation:
                            "from-image"
                    }
                );

            return {
                source:
                    bitmap,
                width:
                    bitmap.width,
                height:
                    bitmap.height,
                close: () => {

                    try {
                        bitmap.close();
                    } catch (error) { console.warn("Falha ao liberar recurso de imagem:", error); }
                }
            };

        } catch (error) {

            console.warn(
                "createImageBitmap falhou. Tentando Image:",
                error
            );
        }
    }

    const objectUrl =
        URL.createObjectURL(
            file
        );

    try {

        const image =
            await new Promise(
                (
                    resolve,
                    reject
                ) => {

                    const img =
                        new Image();

                    img.onload =
                        () =>
                            resolve(
                                img
                            );

                    img.onerror =
                        () =>
                            reject(
                                new Error(
                                    "O navegador não conseguiu decodificar esta imagem."
                                )
                            );

                    img.src =
                        objectUrl;
                }
            );

        return {
            source:
                image,
            width:
                image.naturalWidth,
            height:
                image.naturalHeight,
            close:
                () => {}
        };

    } finally {

        URL.revokeObjectURL(
            objectUrl
        );
    }
}


function canvasToBlob(
    canvas,
    quality
) {

    return new Promise(
        (
            resolve,
            reject
        ) => {

            canvas.toBlob(
                blob => {

                    if (!blob) {

                        reject(
                            new Error(
                                "Não foi possível gerar a imagem otimizada."
                            )
                        );

                        return;
                    }

                    resolve(blob);
                },
                "image/jpeg",
                quality
            );
        }
    );
}


async function optimizeProductImage(
    file
) {

    if (!file) {

        throw new Error(
            "Arquivo de imagem inválido."
        );
    }

    if (
        !file.type ||
        !file.type.startsWith(
            "image/"
        )
    ) {

        throw new Error(
            "O arquivo selecionado não é uma imagem válida."
        );
    }

    const image =
        await loadImageForOptimization(
            file
        );

    try {

        const originalWidth =
            Number(
                image.width || 0
            );

        const originalHeight =
            Number(
                image.height || 0
            );

        if (
            !originalWidth ||
            !originalHeight
        ) {

            throw new Error(
                "Não foi possível identificar as dimensões da imagem."
            );
        }

        const qualityAttempts = [
            PRODUCT_IMAGE_INITIAL_QUALITY,
            0.76,
            0.70,
            0.64,
            0.58,
            0.52,
            0.46,
            0.40,
            0.34,
            0.28
        ];

        const dimensionAttempts = [
            1600,
            1400,
            1200,
            1000,
            900,
            800
        ];

        let lastBlob = null;

        for (
            let dimensionIndex = 0;
            dimensionIndex <
                dimensionAttempts.length;
            dimensionIndex++
        ) {

            const maxDimension =
                dimensionAttempts[
                    dimensionIndex
                ];

            const scale =
                Math.min(
                    1,
                    maxDimension /
                    Math.max(
                        originalWidth,
                        originalHeight
                    )
                );

            const dimensions = {

                width:
                    Math.max(
                        1,
                        Math.round(
                            originalWidth *
                            scale
                        )
                    ),

                height:
                    Math.max(
                        1,
                        Math.round(
                            originalHeight *
                            scale
                        )
                    )
            };

            const canvas =
                document.createElement(
                    "canvas"
                );

            canvas.width =
                dimensions.width;

            canvas.height =
                dimensions.height;

            const context =
                canvas.getContext(
                    "2d",
                    {
                        alpha: false
                    }
                );

            if (!context) {

                throw new Error(
                    "O navegador não conseguiu preparar o processamento da imagem."
                );
            }

            context.imageSmoothingEnabled =
                true;

            context.imageSmoothingQuality =
                "high";

            context.drawImage(
                image.source,
                0,
                0,
                dimensions.width,
                dimensions.height
            );

            for (
                let qualityIndex = 0;
                qualityIndex <
                    qualityAttempts.length;
                qualityIndex++
            ) {

                const blob =
                    await canvasToBlob(
                        canvas,
                        qualityAttempts[
                            qualityIndex
                        ]
                    );

                lastBlob =
                    blob;

                if (
                    blob.size <=
                    PRODUCT_IMAGE_MAX_SIZE
                ) {

                    return new File(
                        [blob],
                        createOptimizedImageName(
                            file.name
                        ),
                        {
                            type:
                                "image/jpeg",
                            lastModified:
                                Date.now()
                        }
                    );
                }
            }
        }

        if (
            lastBlob &&
            lastBlob.size <=
            PRODUCT_IMAGE_MAX_SIZE
        ) {

            return new File(
                [lastBlob],
                createOptimizedImageName(
                    file.name
                ),
                {
                    type:
                        "image/jpeg",
                    lastModified:
                        Date.now()
                }
            );
        }

        throw new Error(
            "Não foi possível reduzir esta imagem para menos de 8 MB."
        );

    } finally {

        if (
            image?.close
        ) {
            image.close();
        }
    }
}


function createOptimizedImageName(
    originalName
) {

    const baseName =
        String(
            originalName ||
            "produto"
        )
            .replace(
                /\.[^/.]+$/,
                ""
            )
            .replace(
                /[^a-zA-Z0-9_-]+/g,
                "-"
            )
            .replace(
                /^-+|-+$/g,
                ""
            );

    const safeBaseName =
        baseName ||
        "produto";

    return (
        `${safeBaseName}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 10)}.jpg`
    );
}


function createProductImageStoragePath(
    productId,
    file,
    index,
    userId = currentUser?.id
) {

    const safeName =
        createOptimizedImageName(
            file?.name ||
            `foto-${index + 1}`
        );

    return [
        userId,
        "products",
        productId,
        `${Date.now()}-${index}-${safeName}`
    ].join("/");
}


async function loadProductImages(
    productIds = []
) {
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);

    const requestedUserId = currentUser?.id;

    if (
        !currentUser ||
        !productIds.length
    ) {
        return;
    }

    const uniqueProductIds =
        [
            ...new Set(
                productIds.filter(
                    Boolean
                )
            )
        ];

    if (
        !uniqueProductIds.length
    ) {
        return;
    }

    try {
        const {
            data,
            error
        } =
            await fetchAllRows(() => client
                .from(
                    "product_images"
                )
                .select(`
                    id,
                    product_id,
                    storage_path,
                    public_url,
                    is_primary,
                    product_color_id,
                    is_color_primary,
                    display_order
                `)
                .eq(
                    "user_id",
                    userId
                )
                .in(
                    "product_id",
                    uniqueProductIds
                )
                .order(
                    "display_order"
                ));

        if (generation !== sessionGeneration) return;
        if (error) throw error;

        if (currentUser?.id !== requestedUserId) return;
        const loadedImages = Object.fromEntries(uniqueProductIds.map(id => [id, []]));
        (
            data || []
        ).forEach(
            image => {

                if (
                    !loadedImages[
                        image.product_id
                    ]
                ) {

                    loadedImages[
                        image.product_id
                    ] = [];
                }

                loadedImages[
                    image.product_id
                ].push(
                    image
                );
            }
        );
        productImagesCache = { ...productImagesCache, ...loadedImages };
    } catch (error) {
        if (generation !== sessionGeneration) return;
        console.error("Falha em loadProductImages", error);
        showDataLoadError();
    }
}


async function uploadProductImages(client, userId, generation, productId) {
    for (const photo of productPhotosDraft) {
        if (!photo.file || photo.storage_path) continue;
        const file = await optimizeProductImage(photo.file);
        if (generation !== sessionGeneration) throw new Error("A sessão mudou.");
        if (file.size > PRODUCT_IMAGE_MAX_SIZE) throw new Error("A imagem excede 8 MB após otimização.");
        const path = createProductImageStoragePath(productId, file, 0, userId);
        const { error } = await client.storage.from("product-images").upload(path, file, { contentType: "image/jpeg", upsert: false });
        if (error) throw error;
        if (generation !== sessionGeneration) throw new Error("A sessão mudou.");
        photo.storage_path = path;
        photo.public_url = client.storage.from("product-images").getPublicUrl(path).data.publicUrl;
    }
}
function isConfirmedRpcRejection(error) {
    return /^(22|23|28|42|P0)[0-9A-Z]{3}$/.test(error.code || "") || ["40001","40P01"].includes(error.code);
}
function productOperationError(error) {
    if (error.code === "42501") return "Operação bloqueada pelas permissões do banco. O modo de manutenção pode estar ativo. Seu rascunho foi mantido.";
    if (error.code === "40001") return "O produto ou estoque mudou. Seu rascunho foi mantido; reabra o produto para conferir os dados atuais antes de salvar.";
    return error.message || "Não foi possível confirmar a operação. Confira sua conexão.";
}
async function productRpc(client, args) {
    const normalized = {p_product_id:null,p_expected_revision:null,p_product:{},p_colors:[],p_variants:[],p_images:[],p_remove_image_ids:[],...args};
    const result = await CommerceUI.mutate("product_save", {args:normalized});
    if (!result?.product || !result.color_keys || !Array.isArray(result.variants)) throw new Error("Produto sem confirmação. Confira a tentativa pendente antes de repetir.");
    return result;
}
async function removeConfirmedProductFiles(client, paths, userId) {
    // A transação já confirmou a remoção dos metadados. Storage não participa dela.
    // Guarda o manifesto para tentar novamente em uma próxima gravação confirmada.
    const key = `mabijufit-storage-cleanup:${userId}`;
    try {
        const queued = JSON.parse(localStorage.getItem(key) || "[]");
        const safe = [...new Set([...queued, ...(paths || [])])].filter(path => typeof path === "string" && path.startsWith(`${userId}/products/`));
        if (!safe.length) return true;
        localStorage.setItem(key, JSON.stringify(safe));
        for (let offset = 0; offset < safe.length; offset += 100) {
            const batch = safe.slice(offset, offset + 100);
            const {data, error: readError} = await client.from("product_images").select("storage_path").eq("user_id", userId).in("storage_path", batch);
            if (readError) return false;
            const unreferenced = batch.filter(path => !data.some(image => image.storage_path === path));
            if (unreferenced.length) {
                const {error} = await client.storage.from("product-images").remove(unreferenced);
                if (error) return false;
            }
            const remaining = JSON.parse(localStorage.getItem(key) || "[]").filter(path => !batch.includes(path));
            localStorage.setItem(key, JSON.stringify(remaining));
        }
        return true;
    } catch (error) {
        console.warn("Limpeza de arquivos pendente após confirmação dos metadados", error);
        return false;
    }
}

// =========================================================
// NAVEGAÇÃO
// =========================================================

const sectionMap = {
    divulgacao: "divulgacaoScreen",

    home:
        "homeScreen",

    products:
        "productsScreen",

    settings:
        "settingsScreen",

    stock:
        "stockScreen",

    sales:
        "salesScreen",

    orderNotes:
        "orderNotesScreen",

    finance:
        "financeScreen"
};


function showSection(
    sectionName
) {

    if (
        !sectionMap[
            sectionName
        ]
    ) {

        sectionName =
            "home";
    }

    currentSection =
        sectionName;

    Object.entries(
        sectionMap
    ).forEach(
        (
            [
                name,
                elementId
            ]
        ) => {

            const section =
                $(elementId);

            if (!section) {
                return;
            }

            section.hidden =
                name !==
                sectionName;
        }
    );

    document
        .querySelectorAll(
            ".nav-item"
        )
        .forEach(
            button => {

                button.setAttribute("aria-current", button.dataset.section === sectionName ? "page" : "false");
                button.classList.toggle(
                    "active",
                    button.dataset.section ===
                    sectionName
                );
            }
        );

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

    if (
        sectionName ===
        "home"
    ) {

        loadDashboard();
    }

    if (
        sectionName ===
        "products"
    ) {

        loadProductsPage();
    }

    if (
        sectionName ===
        "settings"
    ) {

        Promise.all([
            loadCategories(),
            loadColors(),
            loadSizes()
        ]);
    }

    if (
        sectionName ===
        "stock"
    ) {

        loadStock();
    }

    if (
        sectionName ===
        "sales"
    ) {

        loadSales();
        loadFinance();
        loadVariants();
    }

    if (
        sectionName ===
        "finance"
    ) {

        loadFinance();
        loadSales();
    }

    if (sectionName === "orderNotes" && typeof OrderNotes !== "undefined") {
        OrderNotes.load();
    }
}


// =========================================================
// MODAIS — CONTROLE CENTRAL
// =========================================================

function initializeModals() {

    document
        .querySelectorAll(
            ".modal"
        )
        .forEach(
            modal => {

                /*
                 * Nenhum modal pode nascer aberto.
                 *
                 * A abertura somente acontece através
                 * de openModal().
                 */

                modal.hidden =
                    true;

                modal.setAttribute(
                    "aria-hidden",
                    "true"
                );
            }
        );

    document.body.classList.remove(
        "modal-open"
    );
}


function openModal(
    id
) {
    $("appToast").hidden = true;

    const modal =
        $(id);

    if (!modal) {

        console.warn(
            `Modal não encontrado: ${id}`
        );

        return false;
    }

    if (!document.querySelector(".modal:not([hidden])")) lastFocusedElement =
        document.activeElement instanceof
            HTMLElement
            ? document.activeElement
            : null;

    /*
     * Fecha somente outros modais.
     * Isso evita que dois formulários fiquem
     * visíveis ao mesmo tempo.
     */

    document
        .querySelectorAll(
            ".modal"
        )
        .forEach(
            otherModal => {

                if (
                    otherModal !==
                    modal
                ) {

                    otherModal.hidden =
                        true;

                    otherModal.setAttribute(
                        "aria-hidden",
                        "true"
                    );
                }
            }
        );

    modal.hidden =
        false;
    modal.querySelectorAll(".modal-body, .modal-content > form").forEach(element => { element.scrollTop = 0; });
    $("appScreen").inert = true;
    $("loginScreen").inert = true;

    modal.setAttribute(
        "aria-hidden",
        "false"
    );

    document.body.classList.add(
        "modal-open"
    );

    window.requestAnimationFrame(
        () => {

            const closeButton =
                modal.querySelector(
                    ".modal-close"
                );

            closeButton?.focus({ preventScroll: true });
        }
    );

    return true;
}


function closeModal(
    id
) {
    if (id === "productPhotoModal" && productPhotoViewer?.returnModalId) {
        const {returnModalId, trigger} = productPhotoViewer;
        productPhotoViewer = null;
        openModal(returnModalId);
        window.requestAnimationFrame(() => { if (trigger?.isConnected) trigger.focus(); });
        return;
    }
    if (id === "productPhotoModal") productPhotoViewer = null;

    if ((id === "saleModal" && saleSubmitting) ||
        (id === "productModal" && productSaving) ||
        (id === "transactionModal" && transactionSaving) ||
        (id === "deleteFinanceModal" && financeDeleting) ||
        (id === "cancelSaleModal" && saleCancelling) || (id === "commerceModal" && CommerceUI.busy)) return;
    const modal =
        $(id);

    if (!modal) {
        return;
    }

    if (id === "transactionModal") transactionEditTarget = null;
    if (id === "deleteFinanceModal") financeDeleteTarget = null;
    if (id === "saleDetailsModal") saleDetailsRevision++;
    if (id === "cancelSaleModal") saleCancellationTarget = null;
    modal.hidden =
        true;

    modal.setAttribute(
        "aria-hidden",
        "true"
    );

    const visibleModal =
        document.querySelector(
            ".modal:not([hidden])"
        );

    if (!visibleModal) {
        $("appScreen").inert = false;
        $("loginScreen").inert = false;

        document.body.classList.remove(
            "modal-open"
        );

        if (
            lastFocusedElement &&
            document.contains(
                lastFocusedElement
            )
        ) {
            lastFocusedElement.focus();
        } else if (lastFocusedElement?.dataset.openSale) {
            // A recarga da lista pode ter substituído o card durante a consulta.
            [...document.querySelectorAll("[data-open-sale]")].find(element =>
                element.dataset.openSale === lastFocusedElement.dataset.openSale && element.getClientRects().length
            )?.focus();
        }

        lastFocusedElement = null;
    }

    if (
        id ===
        "saleModal"
    ) {

        closeSaleProductPicker();
    }
}


// =========================================================
// LOGIN
// =========================================================

async function handleLogin(
    event
) {
    event.preventDefault();

    event.stopPropagation();

    const emailInput =
        $("email");

    const passwordInput =
        $("password");

    const button =
        $("loginButton");

    const email =
        emailInput?.value.trim() ||
        "";

    const password =
        passwordInput?.value ||
        "";

    showMessage(
        "loginMessage",
        ""
    );

    if (
        !email ||
        !password
    ) {

        showMessage(
            "loginMessage",
            "Informe o e-mail e a senha."
        );

        return;
    }

    setLoading(
        button,
        true,
        "Entrando..."
    );

    try {

        const {
            data,
            error
        } =
            await supabaseClient
                .auth
                .signInWithPassword({
                    email,
                    password
                });

        if (error) {
            throw error;
        }

        if (
            !data?.session
        ) {

            showMessage(
                "loginMessage",
                "Login realizado, mas nenhuma sessão foi criada."
            );

            return;
        }

        await showApplication(
            data.user
        );

    } catch (
        error
    ) {

        console.error(
            "Erro no login:",
            error
        );

        showMessage(
            "loginMessage",
            getAuthErrorMessage(
                error
            )
        );

    } finally {

        setLoading(
            button,
            false
        );
    }
}


async function handleLogout() {
    if (saleSubmitting || productSaving || transactionSaving || financeDeleting || saleCancelling) {
        alert("Aguarde a operação terminar antes de sair.");
        return;
    }
    try {
        const { error } = await supabaseClient.auth.signOut();
        if (error) throw error;
        resetSessionState();
    } catch (error) {
        console.error("Erro ao sair:", error);
        alert("Não foi possível encerrar a sessão. Tente novamente.");
    }
}

function resetSessionState() {
    CommerceUI.reset();
    if (typeof OrderNotes !== "undefined") OrderNotes.reset();
    if (typeof PostGenerator !== "undefined") PostGenerator.reset();
    productColorsCache = []; productColorsDraft = []; selectedProductColor = null;
    $("productForm").inert = false;
    saleCancellationTarget = null;
    currentProfile = null;
    profileLoadPromise = null;
    renderUserGreeting();
    saleDetailsRevision++;
    transactionEditTarget = null;
    transactionSaving = false;
    $("transactionForm").inert = false;
    $("transactionForm").reset();
    $("transactionModal").removeAttribute("aria-busy");
    setLoading($("transactionForm").querySelector('[type="submit"]'), false);
    financeDeleteTarget = null;
    clearTimeout(toastTimer);
    $("appToast").hidden = true;
    stockFilter = "all"; productFilter = "all"; financeFilter = "all";
    selectFilter("stockFilters", "stockFilter", "all");
    selectFilter("productFilters", "productFilter", "all");
    selectFilter("financeFilters", "financeFilter", "all");
    ["productSearch", "stockSearch", "salesSearch", "financeSearch"].forEach(id => { $(id).value = ""; });
    currentFinancePeriod = "month";
    $("financePeriod").value = "month";
    showRegistration("categories");
    document.getElementById("dataLoadError")?.remove();
    sessionGeneration++;
    initializationPromise = null;
    categoriesCache = []; colorsCache = []; sizesCache = [];
    productsCache = []; variantsCache = []; salesCache = []; financeCache = [];
    saleItemsBySale.clear();
    saleItemsState = "idle";
    $("salesList")?.replaceChildren();
    if ($("salesSearchFeedback")) $("salesSearchFeedback").hidden = true;
    productImagesCache = {};
    productVariationsDraft = []; editingProductId = null;
    saleDraft = []; productEditRevision = null; productSaveUncertain = false; removedProductImageIds = [];
    saleProductPickerOpen = false; saleVariantSelectionProductId = null;
    currentUser =
        null;

    appInitialized =
        false;
    $("appScreen").inert = false;
    $("loginScreen").inert = false;

    currentSection =
        "home";

    clearProductPhotosDraft();

    document
        .querySelectorAll(
            ".modal"
        )
        .forEach(
            modal => {

                modal.hidden =
                    true;

                modal.setAttribute(
                    "aria-hidden",
                    "true"
                );
            }
        );

    document.body.classList.remove(
        "modal-open"
    );

    const appScreen =
        $("appScreen");

    const loginScreen =
        $("loginScreen");

    if (appScreen) {
        appScreen.hidden =
            true;
    }

    if (loginScreen) {
        loginScreen.hidden =
            false;
    }
}

async function showApplication(
    user
) {

    if (!user?.id) return;
    if (currentUser?.id !== user.id) resetSessionState();
    const generation = sessionGeneration;
    currentUser =
        user;

    const loginScreen =
        $("loginScreen");

    const appScreen =
        $("appScreen");

    const wasVisible =
        appScreen &&
        !appScreen.hidden;

    if (loginScreen) {
        loginScreen.hidden =
            true;
    }

    if (appScreen) {
        appScreen.hidden = !appInitialized;
    }

    renderUserGreeting();

    if (
        !appInitialized
    ) {

        appInitialized =
            true;

        initializationPromise = loadInitialData();
        await initializationPromise;
        if (generation !== sessionGeneration) return;
        if (appScreen) appScreen.hidden = false;

        showSection(
            "home"
        );

        return;
    }

    if (initializationPromise) await initializationPromise;
    if (generation !== sessionGeneration) return;

    if (!wasVisible) {

        showSection(
            currentSection ||
            "home"
        );
    }
}


// =========================================================
// CATEGORIAS
// =========================================================

function renderUserGreeting() {
    const fullName = typeof currentProfile?.full_name === "string"
        ? currentProfile.full_name.trim().replace(/\s+/g, " ") : "";
    $("userName").textContent = fullName ? `Olá, ${fullName}` : "Olá";
    $("userName").title = $("userName").textContent;
}

function loadUserProfile() {
    if (!currentUser) return Promise.resolve();
    if (profileLoadPromise) return profileLoadPromise;
    const userId = currentUser.id;
    const generation = sessionGeneration;
    const client = sessionClient(userId, generation);
    profileLoadPromise = (async () => {
        try {
            const { data, error } = await client.from("profiles").select("full_name").eq("id", userId).maybeSingle();
            if (error) throw error;
            if (generation !== sessionGeneration || currentUser?.id !== userId) return;
            currentProfile = data;
            renderUserGreeting();
        } catch (error) {
            if (generation !== sessionGeneration || currentUser?.id !== userId) return;
            currentProfile = null;
            renderUserGreeting();
            console.warn("Não foi possível carregar o nome do perfil.");
        }
    })();
    return profileLoadPromise;
}

async function loadCategories() {
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    try {
        const {
            data,
            error
        } =
            await fetchAllRows(() => client
                .from(
                    "categories"
                )
                .select("*")
                .eq(
                    "user_id",
                    userId
                )
                .order("name"));

        if (generation !== sessionGeneration) return;
        if (error) throw error;

        categoriesCache =
            data || [];

        renderCategories();
        populateCategorySelect();
    } catch (error) {
        if (generation !== sessionGeneration) return;
        console.error("Falha em loadCategories", error);
        showDataLoadError();
    }
}


function renderCategories() {

    const container =
        $("categoriesList");

    if (!container) {
        return;
    }

    if (
        !categoriesCache.length
    ) {

        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">${iconSvg("bag")}</div>
                <strong>Nenhuma categoria cadastrada</strong>
                <p>Crie categorias para organizar seus produtos.</p>
            </div>
        `;

        return;
    }

    container.innerHTML =
        categoriesCache
            .map(
                category => `

                <div class="category-card">

                    <div class="category-card-info">
                    ${category.is_active === false ? '<small class="status-badge">Inativa</small>' : ''}

                        <strong>
                            ${escapeHtml(
                                category.name
                            )}
                        </strong>

                        <span>
                            ${escapeHtml(
                                category.description ||
                                "Sem descrição"
                            )}
                        </span>

                    </div>

                    <div class="category-card-actions">

                        <button
                            type="button"
                            class="icon-button"
                            data-edit-category="${category.id}"
                            aria-label="Editar categoria ${escapeHtml(category.name)}"
                        >
                            ✎
                        </button>

                        <button
                            type="button"
                            class="icon-button danger"
                            data-delete-category="${category.id}"
                            aria-label="Excluir categoria ${escapeHtml(category.name)}"
                        >
                            ×
                        </button>

                    </div>

                </div>
            `
            )
            .join("");
}


function populateCategorySelect(preservedCategoryId = null) {

    const select =
        $("productCategory");

    if (!select) {
        return;
    }

    const current =
        select.value;

    select.innerHTML = `
        <option value="">
            Selecione
        </option>
    `;

    categoriesCache
        .filter(
            category =>
                category.is_active !== false ||
                category.id === (preservedCategoryId || productsCache.find(product => product.id === editingProductId)?.category_id)
        )
        .forEach(
            category => {

                const option =
                    document.createElement(
                        "option"
                    );

                option.value =
                    category.id;

                option.textContent =
                    category.name;

                select.appendChild(
                    option
                );
            }
        );

    if (
        [
            ...select.options
        ].some(
            option =>
                option.value ===
                current
        )
    ) {

        select.value =
            current;
    }
}


function openCategoryModal(
    category = null
) {

    const form =
        $("categoryForm");

    if (!form) {
        return;
    }

    form.reset();

    $("categoryId").value =
        category?.id || "";

    $("categoryName").value =
        category?.name || "";

    $("categoryDescription").value =
        category?.description || "";

    $("categoryActive").checked =
        category?.is_active !==
        false;

    showMessage(
        "categoryFormMessage",
        ""
    );

    openModal(
        "categoryModal"
    );
}


async function saveCategory(
    event
) {
    event.preventDefault();
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    const id =
        $("categoryId")
            .value
            .trim();

    const name =
        $("categoryName")
            .value
            .trim();

    const description =
        $("categoryDescription")
            .value
            .trim();

    const isActive =
        $("categoryActive")
            .checked;

    if (!name) {

        showMessage(
            "categoryFormMessage",
            "Informe o nome da categoria."
        );

        return;
    }

    const payload = {
        name,
        description,
        is_active:
            isActive
    };

    try {

        let query;

        if (id) {

            query =
                await client
                    .from(
                        "categories"
                    )
                    .update(
                        payload
                    )
                    .eq(
                        "id",
                        id
                    )
                    .eq(
                        "user_id",
                        userId
                    ).select("id").single();

        } else {

            query =
                await client
                    .from(
                        "categories"
                    )
                    .insert({
                        ...payload,
                        user_id:
                            userId
                    });
        }

        if (query.error) {
            throw query.error;
        }

        closeModal(
            "categoryModal"
        );
        showToast("Categoria salva.");

        await loadCategories();

    } catch (
        error
    ) {

        console.error(
            "Erro ao salvar categoria:",
            error
        );

        showMessage(
            "categoryFormMessage",
            "Não foi possível salvar a categoria. Verifique a conexão e tente novamente."
        );
    }
}


async function deleteCategory(
    id
) {
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    if (
        !confirm(
            "Excluir esta categoria?"
        )
    ) {
        return;
    }

    const {
        error
    } =
        await client
            .from(
                "categories"
            )
            .delete()
            .eq(
                "id",
                id
            )
            .eq(
                "user_id",
                userId
            ).select("id").single();

    if (error) {

        console.error(
            "Erro ao excluir categoria:",
            error
        );

        alert(
            "Não foi possível excluir. Verifique se existem produtos usando esta categoria."
        );

        return;
    }

    await loadCategories();
}


// =========================================================
// CORES
// =========================================================

async function loadColors() {
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    try {
        const {
            data,
            error
        } =
            await fetchAllRows(() => client
                .from(
                    "colors"
                )
                .select("*")
                .eq(
                    "user_id",
                    userId
                )
                .order("name"));

        if (generation !== sessionGeneration) return;
        if (error) throw error;

        colorsCache =
            data || [];

        renderColors();
        renderProductVariationOptions();
    } catch (error) {
        if (generation !== sessionGeneration) return;
        console.error("Falha em loadColors", error);
        showDataLoadError();
    }
}


function renderColors() {

    const container =
        $("colorsList");

    if (!container) {
        return;
    }

    if (
        !colorsCache.length
    ) {

        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">${iconSvg("bag")}</div>
                <strong>Nenhuma cor cadastrada</strong>
                <p>Cadastre cores para utilizar nos produtos.</p>
            </div>
        `;

        return;
    }

    container.innerHTML =
        colorsCache
            .map(
                color => {

                    const hex =
                        color.hex_code ||
                        "#cccccc";

                    return `

                    <div class="color-card">

                        <div class="color-card-info">

                            <span
                                class="color-card-swatch"
                                style="background:${escapeHtml(
                                    hex
                                )}"
                            ></span>

                            <div class="color-card-text">
                        ${color.is_active === false ? '<small class="status-badge">Inativa</small>' : ''}

                                <strong class="color-card-name">
                                    ${escapeHtml(
                                        color.name
                                    )}
                                </strong>

                                <small class="color-card-code">
                                    ${escapeHtml(
                                        hex
                                    )}
                                </small>

                            </div>

                        </div>

                        <div class="color-card-actions">

                            <button
                                type="button"
                                class="icon-button"
                                data-edit-color="${color.id}"
                                aria-label="Editar cor ${escapeHtml(color.name)}"
                            >
                                ✎
                            </button>

                            <button
                                type="button"
                                class="icon-button danger"
                                data-delete-color="${color.id}"
                                aria-label="Excluir cor ${escapeHtml(color.name)}"
                            >
                                ×
                            </button>

                        </div>

                    </div>
                `;
                }
            )
            .join("");
}


function syncColorPreview() {
    const hex = $("colorHex").value.toUpperCase();
    $("colorHexText").value = hex;
    $("colorHexText").setCustomValidity("");
    $("colorPreview").style.background = hex;
    $("colorPreview").setAttribute("aria-label", `Cor selecionada: ${hex}`);
    ["R", "G", "B"].forEach((channel, index) => {
        const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
        const number = $("color" + channel);
        number.value = value;
        number.setCustomValidity("");
        $("color" + channel + "Range").value = value;
    });
}

function syncColorHexInput() {
    const input = $("colorHexText");
    const hex = "#" + input.value.trim().replace(/^#/, "");
    const valid = /^#[0-9a-f]{6}$/i.test(hex);
    input.setCustomValidity(valid ? "" : "Use seis dígitos HEX, por exemplo #8E2D43.");
    if (valid) {
        $("colorHex").value = hex;
        syncColorPreview();
    }
}

function syncColorRGB(channel, source) {
    const number = $("color" + channel);
    number.value = source.value;
    const values = ["R", "G", "B"].map(key => $("color" + key).value);
    const valid = values.every(value => /^\d{1,3}$/.test(value) && Number(value) <= 255);
    number.setCustomValidity(/^\d{1,3}$/.test(number.value) && Number(number.value) <= 255
        ? "" : "Informe um número inteiro entre 0 e 255.");
    if (!valid) return;
    $("colorHex").value = "#" + values.map(value => Number(value).toString(16).padStart(2, "0")).join("");
    syncColorPreview();
}


function openColorModal(
    color = null
) {

    const form =
        $("colorForm");

    if (!form) {
        return;
    }

    form.reset();

    $("colorId").value =
        color?.id || "";

    $("colorName").value =
        color?.name || "";

    $("colorHex").value =
        color?.hex_code ||
        "#E8A0B8";

    $("colorHexText").value =
        color?.hex_code ||
        "#E8A0B8";

    $("colorActive").checked =
        color?.is_active !==
        false;

    syncColorPreview();

    showMessage(
        "colorFormMessage",
        ""
    );

    openModal(
        "colorModal"
    );
}


async function saveColor(
    event
) {
    event.preventDefault();
    if (!$("colorForm").checkValidity()) {
        $("colorForm").reportValidity();
        return;
    }
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    const id =
        $("colorId")
            .value
            .trim();

    const name =
        $("colorName")
            .value
            .trim();

    const hex =
        $("colorHexText")
            .value
            .trim();

    const isActive =
        $("colorActive")
            .checked;

    if (!name) {

        showMessage(
            "colorFormMessage",
            "Informe o nome da cor."
        );

        return;
    }

    if (
        !/^#[0-9A-Fa-f]{6}$/
            .test(hex)
    ) {

        showMessage(
            "colorFormMessage",
            "Informe uma cor hexadecimal válida, por exemplo #E8A0B8."
        );

        return;
    }

    const payload = {
        name,
        hex_code:
            hex.toUpperCase(),
        is_active:
            isActive
    };

    try {

        let query;

        if (id) {

            query =
                await client
                    .from(
                        "colors"
                    )
                    .update(
                        payload
                    )
                    .eq(
                        "id",
                        id
                    )
                    .eq(
                        "user_id",
                        userId
                    ).select("id").single();

        } else {

            query =
                await client
                    .from(
                        "colors"
                    )
                    .insert({
                        ...payload,
                        user_id:
                            userId
                    });
        }

        if (query.error) {
            throw query.error;
        }

        closeModal(
            "colorModal"
        );
        showToast("Cor salva.");

        await loadColors();

    } catch (
        error
    ) {

        console.error(
            "Erro ao salvar cor:",
            error
        );

        showMessage(
            "colorFormMessage",
            "Não foi possível salvar a cor. Verifique a conexão e tente novamente."
        );
    }
}


async function deleteColor(
    id
) {
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    if (
        !confirm(
            "Excluir esta cor?"
        )
    ) {
        return;
    }

    const {
        error
    } =
        await client
            .from(
                "colors"
            )
            .delete()
            .eq(
                "id",
                id
            )
            .eq(
                "user_id",
                userId
            ).select("id").single();

    if (error) {

        console.error(
            "Erro ao excluir cor:",
            error
        );

        alert(
            "Não foi possível excluir esta cor. Ela pode estar vinculada a produtos."
        );

        return;
    }

    await loadColors();
}


// =========================================================
// TAMANHOS
// =========================================================

async function loadSizes() {
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    try {
        const {
            data,
            error
        } =
            await fetchAllRows(() => client
                .from(
                    "sizes"
                )
                .select("*")
                .eq(
                    "user_id",
                    userId
                )
                .order(
                    "display_order"
                )
                .order("name"));

        if (generation !== sessionGeneration) return;
        if (error) throw error;

        sizesCache =
            data || [];

        renderSizes();
        renderProductVariationOptions();
    } catch (error) {
        if (generation !== sessionGeneration) return;
        console.error("Falha em loadSizes", error);
        showDataLoadError();
    }
}


function renderSizes() {

    const container =
        $("sizesList");

    if (!container) {
        return;
    }

    if (
        !sizesCache.length
    ) {

        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">${iconSvg("bag")}</div>
                <strong>Nenhum tamanho cadastrado</strong>
                <p>Cadastre tamanhos para utilizar nos produtos.</p>
            </div>
        `;

        return;
    }

    container.innerHTML =
        sizesCache
            .map(
                size => `

                <div class="size-card">

                    <div class="size-card-info">

                        <span class="size-badge">
                            ${escapeHtml(
                                size.name
                            )}
                        </span>

                        <div>

                            <strong class="size-card-name">
                                Tamanho
                                ${escapeHtml(
                                    size.name
                                )}
                            </strong>

                            ${size.is_active === false ? '<small class="status-badge">Inativo</small>' : ''}
                            <small class="size-card-order">
                                Ordem:
                                ${Number(
                                    size.display_order ||
                                    0
                                )}
                            </small>

                        </div>

                    </div>

                    <div class="size-card-actions">

                        <button
                            type="button"
                            class="icon-button"
                            data-edit-size="${size.id}"
                            aria-label="Editar tamanho ${escapeHtml(size.name)}"
                        >
                            ✎
                        </button>

                        <button
                            type="button"
                            class="icon-button danger"
                            data-delete-size="${size.id}"
                            aria-label="Excluir tamanho ${escapeHtml(size.name)}"
                        >
                            ×
                        </button>

                    </div>

                </div>
            `
            )
            .join("");
}


function openSizeModal(
    size = null
) {

    const form =
        $("sizeForm");

    if (!form) {
        return;
    }

    form.reset();

    $("sizeId").value =
        size?.id || "";

    $("sizeName").value =
        size?.name || "";

    $("sizeDisplayOrder").value =
        size?.display_order ??
        0;

    $("sizeActive").checked =
        size?.is_active !==
        false;

    showMessage(
        "sizeFormMessage",
        ""
    );

    openModal(
        "sizeModal"
    );
}


async function saveSize(
    event
) {
    event.preventDefault();
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    const id =
        $("sizeId")
            .value
            .trim();

    const name =
        $("sizeName")
            .value
            .trim();

    const displayOrder =
        Number(
            $("sizeDisplayOrder")
                .value ||
            0
        );

    const isActive =
        $("sizeActive")
            .checked;

    if (!name) {

        showMessage(
            "sizeFormMessage",
            "Informe o tamanho."
        );

        return;
    }

    const payload = {
        name,
        display_order:
            displayOrder,
        is_active:
            isActive
    };

    try {

        let query;

        if (id) {

            query =
                await client
                    .from(
                        "sizes"
                    )
                    .update(
                        payload
                    )
                    .eq(
                        "id",
                        id
                    )
                    .eq(
                        "user_id",
                        userId
                    ).select("id").single();

        } else {

            query =
                await client
                    .from(
                        "sizes"
                    )
                    .insert({
                        ...payload,
                        user_id:
                            userId
                    });
        }

        if (query.error) {
            throw query.error;
        }

        closeModal(
            "sizeModal"
        );
        showToast("Tamanho salvo.");

        await loadSizes();

    } catch (
        error
    ) {

        console.error(
            "Erro ao salvar tamanho:",
            error
        );

        showMessage(
            "sizeFormMessage",
            "Não foi possível salvar o tamanho. Verifique a conexão e tente novamente."
        );
    }
}


async function deleteSize(
    id
) {
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    if (
        !confirm(
            "Excluir este tamanho?"
        )
    ) {
        return;
    }

    const {
        error
    } =
        await client
            .from(
                "sizes"
            )
            .delete()
            .eq(
                "id",
                id
            )
            .eq(
                "user_id",
                userId
            ).select("id").single();

    if (error) {

        console.error(
            "Erro ao excluir tamanho:",
            error
        );

        alert(
            "Não foi possível excluir este tamanho. Ele pode estar vinculado a produtos."
        );

        return;
    }

    await loadSizes();
}


// =========================================================
// CORES E TAMANHOS
// =========================================================

function colorSwatch(colorId) {
    const hex = colorsCache.find(c => c.id === colorId)?.hex_code || "#cccccc";
    return `<span class="pc-swatch" aria-hidden="true" style="background:${/^#[a-f0-9]{6}$/i.test(hex) ? hex : "#cccccc"}"></span>`;
}
function colorDraftName(key) {
    if (!key) return "Capa do produto";
    const group = productColorsDraft.find(c => c.key === key);
    return colorsCache.find(c => c.id === group?.color_id)?.name || "Sem cor";
}
function renderProductVariationOptions() { renderProductColorEditor(); }
function renderProductVariationsList() { renderProductColorEditor(); }
function renderProductColorEditor() {
    if (!$("productColorChoices")) return;
    normalizePhotoPrincipals();
    $("productColorChoices").innerHTML = colorsCache.filter(c => c.is_active !== false || productColorsDraft.some(g => g.color_id === c.id)).map(c => {
        const added = productColorsDraft.some(g => g.color_id === c.id);
        return `<button type="button" data-pc-add="${c.id}" aria-pressed="${added}" aria-label="${escapeHtml(c.name)}${added ? ', adicionada; abrir cor' : ', adicionar cor'}">${colorSwatch(c.id)}<span>${escapeHtml(c.name)}</span>${added ? '<span class="pc-palette-check" aria-hidden="true">✓</span>' : ''}</button>`;
    }).join("");
    $("productNoColorChoice").innerHTML = '<button type="button" class="text-button" data-pc-add="none">' + (productColorsDraft.some(c => c.color_id === null) ? 'Abrir opção sem cor' : 'Produto sem cor definida?') + '</button>';
    $("productColorTabs").innerHTML = productColorsDraft.map(c => {
        const total = productVariationsDraft.filter(v => v.groupKey === c.key).reduce((n,v) => n + Number(v.quantity),0);
        return `<button type="button" data-pc-select="${c.key}" aria-pressed="${selectedProductColor === c.key}">${c.color_id ? colorSwatch(c.color_id) : ''}<span>${escapeHtml(colorDraftName(c.key))}${c.is_active ? "" : " · Inativa"}</span><small>${total}</small></button>`;
    }).join("") + `<button type="button" data-pc-select="" aria-pressed="${selectedProductColor === null}">Capa do produto</button>`;
    const group = productColorsDraft.find(c => c.key === selectedProductColor);
    $("productColorTitle").innerHTML = `${group?.color_id ? colorSwatch(group.color_id) : ''}${escapeHtml(colorDraftName(selectedProductColor))}`;
    $("productColorSettings").hidden = !group;
    $("productColorSettings").open = false;
    $("productColorActive").checked = group?.is_active !== false;
    $("productSizeSection").hidden = !group;
    $("productVariantsList").innerHTML = group ? sizesCache.filter(z => z.is_active !== false || productVariationsDraft.some(v => v.groupKey === group.key && v.sizeId === z.id)).map(size => {
        const v = productVariationsDraft.find(v => v.groupKey === group.key && v.sizeId === size.id);
        return `<div class="pc-size"><strong>${escapeHtml(size.name)}</strong>
            <label class="pc-size-toggle"><input class="sr-only" type="checkbox" data-pc-size="${size.id}" ${v?.is_active ? "checked" : ""}/><span>${v?.is_active ? "Remover" : "Adicionar"}</span><span class="sr-only"> tamanho ${escapeHtml(size.name)}</span></label>
            ${v?.is_active ? `<div class="pc-stepper"><button type="button" data-pc-step="-1" data-size="${size.id}" aria-label="Diminuir quantidade ${escapeHtml(size.name)}" ${v.quantity <= 0 ? 'disabled' : ''}>−</button><input aria-label="Quantidade ${escapeHtml(size.name)}" type="number" inputmode="numeric" min="0" max="2147483647" step="1" data-pc-quantity="${size.id}" value="${v.quantity}"/><button type="button" data-pc-step="1" data-size="${size.id}" aria-label="Aumentar quantidade ${escapeHtml(size.name)}" ${v.quantity >= 2147483647 ? 'disabled' : ''}>+</button></div>` : ''}
            ${v && !v.is_active && v.quantity ? `<small>${v.quantity} un. preservadas · tamanho indisponível</small>` : ''}</div>`;
    }).join("") : "";
    refreshProductDraftStock();
    renderProductPhotoPreview();
}
function refreshProductDraftStock() {
    $("productColorStock").textContent = `Estoque total: ${productVariationsDraft.reduce((n,v) => n + Number(v.quantity),0)} unidades`;
    const total = productVariationsDraft.filter(v => v.groupKey === selectedProductColor).reduce((n,v) => n + Number(v.quantity),0);
    $("productActiveColorStock").textContent = `${total} ${total === 1 ? 'unidade' : 'unidades'} nesta cor`;
    for (const group of productColorsDraft) {
        const label = document.querySelector(`[data-pc-select="${CSS.escape(group.key)}"] small`);
        if (label) label.textContent = productVariationsDraft.filter(v => v.groupKey === group.key).reduce((n,v) => n + Number(v.quantity),0);
    }
}
function openProductDetails(productId, colorId = undefined) {
    const product = productsCache.find(p => p.id === productId); if (!product) return;
    const groups = productColorsCache.filter(c => c.product_id === productId);
    if (colorId === undefined) colorId = groups.find(c => c.is_active)?.id || groups[0]?.id || null;
    const images = (productImagesCache[productId] || []).filter(p => (p.product_color_id || null) === colorId).sort((a,b) => Number(b.is_color_primary)-Number(a.is_color_primary) || a.display_order-b.display_order);
    const group = groups.find(c => c.id === colorId);
    const stock = variantsCache.filter(v => v.product_id === productId && v.product_color_id === colorId);
    $("productDetailsTitle").textContent = product.name;
    $("productDetailsContent").innerHTML = `<p>${formatCurrency(product.sale_price)} · Estoque total: ${getProductTotalStock(productId)}</p>
        <div class="filter-chips pc-tabs">${groups.map(c => `<button type="button" data-view-product="${productId}" data-view-color="${c.id}" aria-pressed="${c.id === colorId}">${escapeHtml(c.colors?.name || "Sem cor")}${c.is_active ? "" : " · Inativa"}</button>`).join("")}<button type="button" data-view-product="${productId}" data-view-color="" aria-pressed="${colorId === null}">Fotos gerais</button></div>
        <h3>${escapeHtml(group?.colors?.name || (group ? "Sem cor" : "Fotos gerais"))}</h3>
        <div class="pc-gallery">${images.map(p => `<button type="button" class="product-photo-trigger product-gallery-photo" data-photo-product="${escapeHtml(productId)}" data-photo-id="${escapeHtml(p.id || "")}" data-photo-color="${escapeHtml(colorId || "")}" aria-label="Ampliar foto de ${escapeHtml(group?.colors?.name || "produto")}"><img src="${escapeHtml(p.public_url)}" alt="${escapeHtml(group?.colors?.name || "Foto geral")}${p.is_color_primary ? " · Principal" : ""}"/><span class="product-photo-hint" aria-hidden="true">Ampliar</span></button>`).join("") || '<p>Sem fotos neste grupo.</p>'}</div>
        ${stock.map(v => `<p>${escapeHtml(v.sizes?.name || "Sem tamanho")} · ${v.stock_quantity} unidades${v.is_active ? "" : " · Indisponível"}</p>`).join("") || (group ? '<p>Nenhum tamanho cadastrado.</p>' : "")}`;
    if ($("productDetailsModal").hidden) openModal("productDetailsModal");
}

let productPhotoViewer = null;

function openProductPhotoViewer(productId, imageId, colorId = undefined, trigger = document.activeElement) {
    const product = productsCache.find(item => item.id === productId);
    const images = (productImagesCache[productId] || []).filter(photo => photo.public_url &&
        (colorId === undefined || (photo.product_color_id || null) === colorId)).slice().sort((a,b) =>
        Number(colorId === undefined ? b.is_primary : b.is_color_primary) - Number(colorId === undefined ? a.is_primary : a.is_color_primary) ||
        Number(a.display_order || 0) - Number(b.display_order || 0));
    if (!product || !images.length) { showToast("Este produto ainda não tem fotos."); return; }
    const parentModal = document.querySelector(".modal:not([hidden])");
    productPhotoViewer = {product, images, index: Math.max(0, images.findIndex(photo => photo.id === imageId)),
        returnModalId: parentModal?.id !== "productPhotoModal" ? parentModal?.id : null, trigger};
    renderProductPhotoViewer();
    openModal("productPhotoModal");
}

function renderProductPhotoViewer() {
    if (!productPhotoViewer) return;
    const {product, images, index} = productPhotoViewer;
    const photo = images[index];
    const group = productColorsCache.find(item => item.id === photo.product_color_id);
    const color = group?.colors?.name || (group ? "Sem cor" : "Foto geral");
    $("productPhotoTitle").textContent = `${product.name} · ${color}`;
    $("productPhotoCounter").textContent = `${index + 1} de ${images.length}`;
    $("productPhotoPrevious").disabled = index === 0;
    $("productPhotoNext").disabled = index === images.length - 1;
    $("productPhotoZoom").disabled = false;
    $("productPhotoZoom").textContent = "Ampliar";
    $("productPhotoZoom").setAttribute("aria-pressed", "false");
    const stage = $("productPhotoStage"), image = $("productPhotoImage");
    stage.classList.remove("is-zoomed"); stage.scrollTop = 0; stage.scrollLeft = 0;
    image.hidden = false;
    image.alt = `${product.name} · ${color} · Foto ${index + 1}`;
    $("productPhotoMessage").textContent = "Carregando foto…";
    image.onload = () => { $("productPhotoMessage").textContent = ""; };
    image.onerror = () => {
        image.hidden = true;
        $("productPhotoZoom").disabled = true;
        $("productPhotoOriginal").hidden = true;
        $("productPhotoOriginal").removeAttribute("href");
        $("productPhotoMessage").textContent = "Não foi possível carregar esta foto. Confira a conexão ou tente a próxima.";
    };
    const original = $("productPhotoOriginal");
    try {
        const url = new URL(photo.public_url, window.location.href);
        original.hidden = !["http:", "https:", "blob:"].includes(url.protocol);
        if (!original.hidden) original.href = url.href; else original.removeAttribute("href");
    } catch { original.hidden = true; original.removeAttribute("href"); }
    image.src = photo.public_url;
}

function stepProductPhoto(direction) {
    if (!productPhotoViewer) return;
    const next = productPhotoViewer.index + Number(direction);
    if (next < 0 || next >= productPhotoViewer.images.length) return;
    productPhotoViewer.index = next;
    renderProductPhotoViewer();
}

function toggleProductPhotoZoom() {
    if (!productPhotoViewer || $("productPhotoImage").hidden) return;
    const zoomed = $("productPhotoStage").classList.toggle("is-zoomed");
    $("productPhotoZoom").textContent = zoomed ? "Ajustar à tela" : "Ampliar";
    $("productPhotoZoom").setAttribute("aria-pressed", String(zoomed));
}

function bindProductColorEvents() {
    $("productForm").addEventListener("click", event => {
        const b = event.target.closest("button"); if (!b || productSaving) return;
        if (b.dataset.pcSource) {
            $(b.dataset.pcSource === "camera" ? "productCameraInput" : "productPhotoInput").click();
            return;
        }
        if (b.dataset.pcStep) {
            const v = productVariationsDraft.find(v => v.groupKey === selectedProductColor && v.sizeId === b.dataset.size);
            if (!v?.is_active) return;
            v.quantity = Math.max(0, Math.min(2147483647, v.quantity + Number(b.dataset.pcStep)));
            const input = document.querySelector(`[data-pc-quantity="${CSS.escape(b.dataset.size)}"]`);
            input.value = v.quantity;
            input.dispatchEvent(new Event("input", {bubbles:true}));
            return;
        }
        if (b.hasAttribute("data-pc-add")) {
            const color_id = b.dataset.pcAdd === "none" ? null : b.dataset.pcAdd;
            let group = productColorsDraft.find(c => c.color_id === color_id);
            if (!group) { group = { key: crypto.randomUUID(), color_id, is_active: true }; productColorsDraft.push(group); }
            selectedProductColor = group.key;
        } else if (b.hasAttribute("data-pc-select")) selectedProductColor = b.dataset.pcSelect || null;
        else if (b.dataset.pcOrder) {
            const i = productColorsDraft.findIndex(c => c.key === selectedProductColor), j = i + Number(b.dataset.pcOrder);
            if (i >= 0 && j >= 0 && j < productColorsDraft.length) [productColorsDraft[i],productColorsDraft[j]] = [productColorsDraft[j],productColorsDraft[i]];
        } else if (b.dataset.pcPhoto) {
            const p = productPhotosDraft.find(p => p.key === b.dataset.key); if (!p) return;
            if (b.dataset.pcPhoto === "cover") productPhotosDraft.forEach(x => x.is_primary = x === p);
            if (b.dataset.pcPhoto === "primary") productPhotosDraft.filter(x => x.groupKey === p.groupKey).forEach(x => x.is_color_primary = x === p);
            if (b.dataset.pcPhoto === "remove") {
                if (p.id) removedProductImageIds.push(p.id);
                productPhotosDraft = productPhotosDraft.filter(x => x !== p);
            }
            if (["up","down"].includes(b.dataset.pcPhoto)) {
                const group = productPhotosDraft.filter(x => x.groupKey === p.groupKey);
                const other = group[group.indexOf(p) + (b.dataset.pcPhoto === "up" ? -1 : 1)];
                if (other) { const i = productPhotosDraft.indexOf(p), j = productPhotosDraft.indexOf(other); [productPhotosDraft[i],productPhotosDraft[j]] = [other,p]; }
            }
        } else return;
        renderProductColorEditor();
        if (b.dataset.pcPhoto) {
            const action = document.querySelector(`[data-key="${CSS.escape(b.dataset.key)}"]`);
            (action?.closest("details")?.querySelector("summary") || document.querySelector(".pc-add-photo"))?.focus({preventScroll:true});
        } else {
            document.querySelector(`[data-pc-select="${CSS.escape(selectedProductColor || '')}"]`)?.focus({preventScroll:true});
        }
    });
    $("productForm").addEventListener("toggle", event => {
        if (!event.target.matches(".pc-photo-options[open]")) return;
        $("productPhotoPreview").querySelectorAll("details[open]").forEach(details => {
            if (details !== event.target) details.open = false;
        });
    }, true);
    $("productForm").addEventListener("input", event => {
        const el = event.target;
        if (!el.dataset.pcQuantity) return;
        const n = Number(el.value);
        if (el.value === "" || !Number.isInteger(n) || n < 0 || n > 2147483647) return;
        const v = productVariationsDraft.find(v => v.groupKey === selectedProductColor && v.sizeId === el.dataset.pcQuantity);
        if (!v?.is_active) return;
        v.quantity = n;
        const stepper = el.closest(".pc-stepper");
        stepper.querySelector('[data-pc-step="-1"]').disabled = n === 0;
        stepper.querySelector('[data-pc-step="1"]').disabled = n === 2147483647;
        refreshProductDraftStock();
    });
    $("productForm").addEventListener("change", event => {
        const el = event.target;
        if (el.id === "productColorActive") productColorsDraft.find(c => c.key === selectedProductColor).is_active = el.checked;
        else if (el.dataset.pcSize) {
            let v = productVariationsDraft.find(v => v.groupKey === selectedProductColor && v.sizeId === el.dataset.pcSize);
            if (v) v.is_active = el.checked;
            else productVariationsDraft.push({ groupKey: selectedProductColor, sizeId: el.dataset.pcSize, quantity: 0, is_active: true });
        } else if (el.dataset.pcQuantity) {
            const n = Number(el.value);
            if (!Number.isInteger(n) || n < 0 || n > 2147483647) { el.reportValidity(); return; }
            productVariationsDraft.find(v => v.groupKey === selectedProductColor && v.sizeId === el.dataset.pcQuantity).quantity = n;
            refreshProductDraftStock();
            return;
        } else if (el.dataset.pcPhotoGroup) {
            const p = productPhotosDraft.find(p => p.key === el.dataset.pcPhotoGroup);
            p.groupKey = el.value || null; p.is_color_primary = false;
        } else return;
        renderProductColorEditor();
        if (el.dataset.pcSize) document.querySelector(`[data-pc-size="${CSS.escape(el.dataset.pcSize)}"]`)?.focus({preventScroll:true});
    });
}

// =========================================================
// PRODUTOS
// =========================================================

async function loadProducts() {
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    try {
        const {
            data,
            error
        } =
            await fetchAllRows(() => client
                .from(
                    "products"
                )
                .select(`
                    *,
                    categories (
                        id,
                        name
                    )
                `)
                .eq(
                    "user_id",
                    userId
                )
                .order("name"));

        if (generation !== sessionGeneration) return;
        if (error) throw error;

        productsCache =
            data || [];

        await loadProductImages(
            productsCache.map(
                product =>
                    product.id
            )
        );

        renderProducts();
    } catch (error) {
        if (generation !== sessionGeneration) return;
        console.error("Falha em loadProducts", error);
        showDataLoadError();
    }
}


function renderProductColorStock(productId, options = {}) {
    const groups = options.groups || productColorsCache.filter(group => group.product_id === productId);
    const variants = options.variants || variantsCache.filter(variant => variant.product_id === productId);
    if (!groups.length) return '<span class="product-card-sizes">Sem cores cadastradas</span>';
    return `<div class="product-card-colors product-color-stock-list" role="list" aria-label="Estoque por cor e tamanho">${groups.map(group => {
        const rows = variants.filter(variant => variant.product_color_id === group.id).slice().sort((a,b) => {
            const size = variant => sizesCache.find(item => item.id === variant.size_id) || variant.sizes;
            return (size(a)?.display_order ?? 999) - (size(b)?.display_order ?? 999) || (size(a)?.name || "").localeCompare(size(b)?.name || "");
        });
        const quantity = rows.reduce((sum, variant) => sum + Number(variant.stock_quantity || 0), 0);
        const name = group.colors?.name || "Sem cor";
        const hex = /^#[0-9a-f]{6}$/i.test(group.colors?.hex_code || "") ? group.colors.hex_code : "#eeeeee";
        const inactive = group.is_active === false;
        const label = `${name}: ${quantity} ${quantity === 1 ? "unidade" : "unidades"} em estoque${inactive ? "; cor inativa" : ""}`;
        return `<div class="product-card-color product-color-stock-row${quantity === 0 ? " is-empty" : ""}" role="listitem" aria-label="${escapeHtml(label)}">
            <div class="product-color-stock-heading"><span class="product-card-color-dot${!group.colors ? " is-unspecified" : ""}" style="background-color:${hex}" aria-hidden="true"></span>
            <span>${escapeHtml(name)}</span><strong class="product-card-color-quantity">${quantity} un.</strong>${inactive ? '<small>Inativa</small>' : ""}</div>
            <div class="product-color-stock-sizes">${rows.map(variant => {
                const size = sizesCache.find(item => item.id === variant.size_id) || variant.sizes;
                const sizeName = size?.name || "Sem tamanho", amount = Number(variant.stock_quantity || 0);
                const unavailable = inactive || variant.is_active === false;
                return `<span class="product-size-stock${amount === 0 ? " is-empty" : ""}${unavailable ? " is-inactive" : ""}" aria-label="${escapeHtml(`${sizeName}: ${amount} unidades${unavailable ? "; indisponível para venda" : ""}`)}"><strong>${escapeHtml(sizeName)}</strong><b>${amount}</b>${unavailable ? '<small>Inativo</small>' : ""}</span>`;
            }).join("") || '<small>Nenhum tamanho cadastrado</small>'}</div>
        </div>`;
    }).join("")}</div>`;
}

function renderProductCard(
    product
) {


    const totalStock =
        getProductTotalStock(
            product.id
        );

    const minimum =
        Number(
            product.minimum_stock ||
            0
        );

    const status =
        getStockStatus(
            totalStock,
            minimum
        );

    const inactive = product.is_active === false;
    return `
        <article class="product-card">
            <div class="product-card-image-wrapper">
                ${productPhotoButtonHtml(product.id, "product-card-image")}
            </div>
            <div class="product-card-info">
                <strong class="product-card-name">${escapeHtml(product.name)}</strong>
                <span class="product-card-sku">SKU: ${escapeHtml(product.sku || "Sem SKU")}</span>
                <small class="product-card-category">${escapeHtml(product.categories?.name || "Sem categoria")}</small>
                <div class="product-card-price">${formatCurrency(product.sale_price)}</div>
                <div class="product-card-stock">
                    <span>Estoque: <strong>${totalStock}</strong></span>
                    <span class="product-stock-status ${inactive ? "inactive" : status.className}">${inactive ? "Inativo" : status.label}</span>
                </div>
                <div class="product-card-details">
                    ${renderProductColorStock(product.id)}
                </div>
                <button type="button" class="text-button" data-view-product="${product.id}">Ver cores e fotos</button>
                <div class="product-card-actions">
                    <button type="button" class="product-card-edit-button" data-edit-product-button="${product.id}">Editar</button>
                    <button type="button" class="product-card-sell-button" data-quick-sell-product="${product.id}" ${inactive || !getProductVariants(product.id).some(v => v.stock_quantity > 0) ? "disabled" : ""}>Vender</button>
                    <details class="product-more"><summary aria-label="Mais ações de ${escapeHtml(product.name)}">Mais</summary><div>
                    <button type="button" class="product-card-toggle-button" data-toggle-product="${product.id}">${inactive ? "Ativar" : "Desativar"}</button>
                    <button type="button" class="product-card-delete-button" data-delete-product="${product.id}">Excluir</button>
                    </div></details>
                </div>
            </div>
        </article>
    `;
}


function renderProducts() {

    filterProducts({ target: $("productSearch") });
}


function resetProductForm() {
    productColorsDraft = []; selectedProductColor = null; productEditRevision = null; productSaveUncertain = false; removedProductImageIds = [];
    setProductPanel("details");
    $("productForm").querySelectorAll("details").forEach(element => { element.open = false; });

    const form =
        $("productForm");

    if (!form) {
        return;
    }

    clearProductPhotosDraft();

    form.reset();

    $("productId").value =
        "";

    $("productMinimumStock").value =
        "0";

    $("productActive").checked =
        true;

    productVariationsDraft =
        [];

    editingProductId =
        null;


    const title =
        document.querySelector(
            "#productModal [data-modal-title]"
        );

    if (title) {

        title.textContent =
            "Novo produto";
    }

    const existingPhotos =
        $("productExistingPhotos");

    if (existingPhotos) {
        existingPhotos.innerHTML =
            "";
    }

    showMessage(
        "productFormMessage",
        ""
    );

    renderProductVariationOptions();
    renderProductVariationsList();
    populateCategorySelect();
}


async function loadProductForEdit(product) {
    const userId = currentUser?.id, generation = sessionGeneration;
    const client = sessionClient(userId, generation);
    resetProductForm();
    const results = await Promise.all([
        client.from("products").select("*").eq("user_id",userId).eq("id",product.id).single(),
        fetchAllRows(() => client.from("product_colors").select("*").eq("user_id",userId).eq("product_id",product.id)),
        fetchAllRows(() => client.from("product_variants").select("*").eq("user_id",userId).eq("product_id",product.id)),
        fetchAllRows(() => client.from("product_images").select("*").eq("user_id",userId).eq("product_id",product.id))
    ]);
    if (generation !== sessionGeneration) return;
    for (const r of results) if (r.error) throw r.error;
    product = results[0].data;
    editingProductId = product.id; productEditRevision = product.edit_revision;
    populateCategorySelect(product.category_id);
    for (const [field,key] of Object.entries({productId:"id",productName:"name",productSku:"sku",productCategory:"category_id",productDescription:"description",productCostPrice:"cost_price",productSalePrice:"sale_price",productMinimumStock:"minimum_stock"})) $(field).value = product[key] ?? "";
    $("productActive").checked = product.is_active !== false;
    productColorsDraft = results[1].data.sort((a,b) => a.display_order-b.display_order || a.id.localeCompare(b.id)).map(c => ({...c,key:c.id}));
    productVariationsDraft = results[2].data.map(v => ({ variantId:v.id, groupKey:v.product_color_id, sizeId:v.size_id, quantity:Number(v.stock_quantity), expectedQuantity:Number(v.stock_quantity), minimum_stock:v.minimum_stock, is_active:v.is_active }));
    productPhotosDraft = results[3].data.sort((a,b) => a.display_order-b.display_order || a.id.localeCompare(b.id)).map(p => ({...p,key:p.id,groupKey:p.product_color_id}));
    selectedProductColor = productColorsDraft[0]?.key || null;
    $("productModalTitle").textContent = "Editar produto";
    renderProductColorEditor(); openModal("productModal");
}

function openProductModal(
    product = null
) {

    /*
     * IMPORTANTE:
     * sem produto = novo produto.
     * com produto = edição.
     *
     * Nenhuma outra rotina chama esta função
     * durante a inicialização.
     */

    if (product) {

        loadProductForEdit(
            product
        ).catch(
            error => {

                console.error(
                    "Erro ao abrir produto para edição:",
                    error
                );

                alert(
                    "Não foi possível carregar os dados do produto."
                );
            }
        );

        return;
    }

    const pendingKey = `mabijufit-pending-product:${currentUser?.id}`;
    if (localStorage.getItem(pendingKey)) {
        showToast("Um cadastro anterior ficou sem confirmação. Atualize a lista e confira se o produto já existe antes de cadastrar novamente.");
        if (!confirm("Você já atualizou a lista e confirmou que o cadastro anterior não existe? Só confirme após conferir para evitar duplicação.")) return;
        localStorage.removeItem(pendingKey);
    }
    resetProductForm();

    openModal(
        "productModal"
    );
}


async function saveProduct(event) {
    event.preventDefault();
    if (productSaving || !currentUser) return;
    if (productSaveUncertain) { showMessage("productFormMessage", "A última gravação ficou sem confirmação. Reabra o produto na lista antes de tentar novamente; não duplique o cadastro."); return; }
    const userId = currentUser.id, generation = sessionGeneration, client = sessionClient(userId,generation);
    const button = event.submitter || $("productForm").querySelector('[type="submit"]');
    productSaving = true; $("productForm").inert = true; setLoading(button,true,"Salvando…");
    let rpcPending = false;
    let filesCleaned = true;
    try {
        const data = { name:$("productName").value.trim(), sku:$("productSku").value.trim() || null,
            category_id:$("productCategory").value || null, description:$("productDescription").value.trim() || null,
            cost_price:parseFinanceAmount($("productCostPrice").value || 0), sale_price:parseFinanceAmount($("productSalePrice").value || 0),
            minimum_stock:Number($("productMinimumStock").value || 0), is_active:$("productActive").checked };
        if (!data.name || ![data.cost_price,data.sale_price].every(n => Number.isFinite(n) && n >= 0) || !Number.isInteger(data.minimum_stock) || data.minimum_stock < 0 || productVariationsDraft.some(v => !Number.isInteger(v.quantity) || v.quantity < 0)) throw new Error("Confira o nome, os preços e as quantidades do produto.");
        const colors = productColorsDraft.map((c,i) => ({...(c.id ? {id:c.id}:{}), key:c.key,color_id:c.color_id,is_active:c.is_active,display_order:i}));
        const variants = productVariationsDraft.filter(v => v.variantId || v.is_active).map(v => ({
            ...(v.variantId ? {id:v.variantId,expected_stock_quantity:v.expectedQuantity}:{}),color_key:v.groupKey,size_id:v.sizeId,
            stock_quantity:v.quantity,minimum_stock:data.minimum_stock,is_active:v.is_active }));
        if (!editingProductId) localStorage.setItem(`mabijufit-pending-product:${userId}`, JSON.stringify({name:data.name,at:new Date().toISOString()}));
        rpcPending = true;
        const result = await productRpc(client,{p_product_id:editingProductId,p_expected_revision:productEditRevision,p_product:data,p_colors:colors,p_variants:variants});
        rpcPending = false;
        localStorage.removeItem(`mabijufit-pending-product:${userId}`);
        editingProductId = result.product.id; productEditRevision = result.product.edit_revision; $("productId").value = editingProductId;
        for (const c of productColorsDraft) c.id = result.color_keys[c.key];
        for (const v of productVariationsDraft) {
            const group = productColorsDraft.find(c => c.key === v.groupKey);
            const row = result.variants.find(x => x.product_color_id === group.id && x.size_id === v.sizeId);
            if (row) { v.variantId = row.id; v.expectedQuantity = Number(row.stock_quantity); }
        }
        await uploadProductImages(client,userId,generation,editingProductId);
        const images = productPhotosDraft.map((p,i) => ({...(p.id ? {id:p.id}:{storage_path:p.storage_path,public_url:p.public_url}),
            product_color_id:productColorsDraft.find(c => c.key === p.groupKey)?.id || null,display_order:i,is_primary:!!p.is_primary,is_color_primary:!!p.is_color_primary }));
        if (images.length || removedProductImageIds.length) {
            rpcPending = true;
            const saved = await productRpc(client,{p_product_id:editingProductId,p_expected_revision:productEditRevision,p_product:{},p_images:images,p_remove_image_ids:removedProductImageIds});
            rpcPending = false; productEditRevision = saved.product.edit_revision;
            for (const photo of productPhotosDraft) photo.id = saved.images.find(p => p.storage_path === photo.storage_path)?.id;
            removedProductImageIds = [];
            filesCleaned = await removeConfirmedProductFiles(client,saved.removed_storage_paths,userId);
        }
        if (generation !== sessionGeneration) return;
        productSaving = false; closeModal("productModal"); resetProductForm();
        await Promise.all([loadProducts(),loadVariants()]); await loadStock(); await loadDashboard(); showToast(filesCleaned ? "Produto salvo." : "Produto salvo. Alguns arquivos aguardam limpeza no Storage; tentaremos novamente ao salvar fotos.");
    } catch(error) {
        if (generation !== sessionGeneration) return;
        if (rpcPending && !isConfirmedRpcRejection(error)) productSaveUncertain = true;
        if (isConfirmedRpcRejection(error)) localStorage.removeItem(`mabijufit-pending-product:${userId}`);
        showMessage("productFormMessage", productOperationError(error) + (editingProductId ? " Dados já confirmados foram preservados." : ""));
    } finally {
        if (generation === sessionGeneration) { productSaving = false; $("productForm").inert = false; setLoading(button,false); }
    }
}

// =========================================================
// VENDA RÁPIDA A PARTIR DO PRODUTO
// =========================================================

async function openQuickSale(
    productId
) {

    const product =
        productsCache.find(
            item =>
                item.id ===
                productId
        );

    if (!product) {

        alert(
            "Produto não encontrado."
        );

        return;
    }

    await openNewSaleModal({
        productId
    });
}


// =========================================================
// EXCLUSÃO DE PRODUTO
// =========================================================

async function toggleProductActive(productId) {
    const product = productsCache.find(p => p.id === productId); if (!product || !currentUser) return;
    try {
        await productRpc(sessionClient(currentUser.id,sessionGeneration),{p_product_id:product.id,p_expected_revision:product.edit_revision,p_product:{is_active:!product.is_active}});
        await loadProducts(); await loadVariants(); await loadDashboard();
    } catch(error) { showToast(productOperationError(error)); }
}
async function deleteProduct(productId) {
    const product = productsCache.find(p => p.id === productId);
    if (!product || !currentUser || !confirm(`Excluir ${product.name}? Produtos com estoque ou histórico devem ser desativados.`)) return;
    const userId=currentUser.id, generation=sessionGeneration, client=sessionClient(userId,generation);
    try {
        const {data,error} = await client.rpc("pc_delete_product",{p_product_id:productId,p_expected_revision:product.edit_revision});
        if (error) throw error;
        if (data?.product_id !== productId) throw new Error("Exclusão não confirmada. Atualize a lista antes de tentar novamente.");
        const filesCleaned = await removeConfirmedProductFiles(client,data.removed_storage_paths,userId);
        await loadProducts(); await loadVariants(); await loadDashboard(); showToast(filesCleaned ? "Produto excluído." : "Produto excluído. Alguns arquivos aguardam limpeza no Storage.");
    } catch(error) { if (generation === sessionGeneration) showToast(productOperationError(error)); }
}

// =========================================================
// ESTOQUE
// =========================================================

async function loadVariants(includeImages = true) {
    const userId=currentUser?.id, generation=sessionGeneration; if (!userId) return;
    const client=sessionClient(userId,generation);
    try {
        const [groups,variants] = await Promise.all([
            fetchAllRows(() => client.from("product_colors").select("*,colors(id,name,hex_code)").eq("user_id",userId)),
            fetchAllRows(() => client.from("product_variants").select("*,products(id,name,sale_price,cost_price,minimum_stock,is_active),sizes(id,name)").eq("user_id",userId))
        ]);
        if (generation !== sessionGeneration) return;
        if (groups.error || variants.error) throw groups.error || variants.error;
        productColorsCache=groups.data.sort((a,b) => a.display_order-b.display_order || a.id.localeCompare(b.id));
        variantsCache=variants.data.map(v => ({...v,colors:productColorsCache.find(c => c.id === v.product_color_id)?.colors}));
        if (includeImages) await loadProductImages([...new Set([...productsCache.map(p=>p.id),...variantsCache.map(v=>v.product_id)])]);
        renderProducts();
    } catch(error) { if (generation === sessionGeneration) { console.error(error); showDataLoadError(); } }
}
function getOperationalVariants() {
    return variantsCache.filter(v => v.is_active !== false && productColorsCache.find(c => c.id === v.product_color_id)?.is_active === true && (productsCache.find(p => p.id === v.product_id) || v.products)?.is_active !== false);
}

async function loadStock() {

    await loadVariants();

    const activeVariants =
        getOperationalVariants();

    const total =
        activeVariants.reduce(
            (
                sum,
                variant
            ) =>
                sum +
                Number(
                    variant.stock_quantity ||
                    0
                ),
            0
        );

    const low =
        activeVariants.filter(
            variant => {

                const stock =
                    Number(
                        variant.stock_quantity ||
                        0
                    );

                const minimum =
                    Number(
                        variant.minimum_stock ??
                        variant.products
                            ?.minimum_stock ??
                        0
                    );

                return (
                    stock > 0 &&
                    minimum > 0 &&
                    stock <= minimum
                );
            }
        ).length;

    const zero =
        activeVariants.filter(
            variant =>
                Number(
                    variant.stock_quantity ||
                    0
                ) === 0
        ).length;

    if (
        $("stockTotal")
    ) {

        $("stockTotal")
            .textContent =
            total;
    }

    if (
        $("stockLow")
    ) {

        $("stockLow")
            .textContent =
            low;
    }

    if (
        $("stockZero")
    ) {

        $("stockZero")
            .textContent =
            zero;
    }

    renderStock();
}


function stockItemStatus(item) {
    return getStockStatus(item.stock_quantity, item.minimum_stock ?? item.products?.minimum_stock);
}

function stockProductSummaries() {
    const items = getOperationalVariants();
    return productsCache.filter(p => p.is_active !== false).map(product => {
        const variants = items.filter(v => v.product_id === product.id);
        const groups = productColorsCache.filter(g => g.product_id === product.id && g.is_active !== false);
        const sizes = [...new Set(variants.map(v => v.size_id))].map(id => sizesCache.find(s => s.id === id) || variants.find(v => v.size_id === id)?.sizes)
            .filter(Boolean).sort((a,b) => (a.display_order ?? 999) - (b.display_order ?? 999) || a.name.localeCompare(b.name));
        return { product, variants, groups, sizes,
            total: variants.reduce((sum,v) => sum + Number(v.stock_quantity || 0),0),
            low: variants.filter(v => stockItemStatus(v).className === "low").length,
            zero: variants.filter(v => stockItemStatus(v).className === "zero").length };
    }).sort((a,b) => (b.zero > 0) - (a.zero > 0) || (b.low > 0) - (a.low > 0) || a.product.name.localeCompare(b.product.name));
}

function renderStockCard(summary) {
    const {product,total,groups,variants,low,zero} = summary;
    return `<article class="stock-card stock-product-card">
        ${productPhotoButtonHtml(product.id,"stock-card-image")}
        <div class="stock-card-info"><strong>${escapeHtml(product.name)}</strong>
            <span>${groups.length} ${groups.length === 1 ? "cor" : "cores"} · Disponível para venda</span>
            <div class="stock-alert-badges">${zero ? `<span class="status-text zero">${zero} sem estoque</span>` : ""}${low ? `<span class="status-text low">${low} ${low === 1 ? "baixo" : "baixos"}</span>` : ""}</div>
            <button type="button" class="text-button" data-stock-detail="${escapeHtml(product.id)}" aria-label="Ver estoque de ${escapeHtml(product.name)}">Ver estoque</button>
        </div><div class="stock-card-quantity"><strong>${total}</strong><small>${total === 1 ? "unidade" : "unidades"}</small></div>
        <div class="stock-card-breakdown">${renderProductColorStock(product.id, {groups, variants})}</div>
    </article>`;
}

function openStockDetails(productId) {
    const summary = stockProductSummaries().find(s => s.product.id === productId);
    if (!summary) return;
    $("stockDetailTitle").textContent = summary.product.name;
    $("stockDetailTotal").textContent = `Estoque total: ${summary.total} unidades`;
    const photosButton = (productImagesCache[productId] || []).some(photo => photo.public_url)
        ? `<button type="button" class="secondary-button stock-detail-photos" data-photo-product="${escapeHtml(productId)}">Ver fotos do produto</button>` : "";
    $("stockDetailContent").innerHTML = photosButton + (summary.groups.slice().sort((a,b) => a.display_order - b.display_order).map(group => {
        const variants = summary.variants.filter(v => v.product_color_id === group.id).sort((a,b) => {
            const order = id => sizesCache.find(s => s.id === id)?.display_order ?? 999;
            return order(a.size_id)-order(b.size_id) || (a.sizes?.name || "").localeCompare(b.sizes?.name || "");
        });
        const hex = /^#[0-9a-f]{6}$/i.test(group.colors?.hex_code || "") ? group.colors.hex_code : "#eeeeee";
        return `<section class="stock-color-detail"><header><span class="stock-color-dot" style="background:${hex}"></span><strong>${escapeHtml(group.colors?.name || "Sem cor")}</strong><span>${variants.reduce((n,v) => n+Number(v.stock_quantity || 0),0)} un.</span></header>
            ${variants.map(v => { const status = stockItemStatus(v); return `<div class="stock-size-detail"><strong>${escapeHtml(v.sizes?.name || "Sem tamanho")}</strong><span>${Number(v.stock_quantity || 0)} un.</span>${status.className !== "normal" ? `<small class="status-text ${status.className}">${status.label}</small>` : '<small class="stock-normal">Normal</small>'}</div>`; }).join("") || '<p class="muted">Nenhum tamanho cadastrado.</p>'}
            <button type="button" class="text-button" data-adjust-stock="${escapeHtml(productId)}" data-stock-color="${escapeHtml(group.id)}">Ajustar estoque</button></section>`;
    }).join("") || `<p>Nenhuma cor cadastrada.</p><button type="button" class="text-button" data-adjust-stock="${escapeHtml(productId)}">Ajustar estoque</button>`);
    openModal("stockDetailModal");
}


function renderStock() {
    filterStock({ target: $("stockSearch") });
}


// =========================================================
// VENDAS — INTERFACE
// =========================================================

function resetSaleDraft() {
    CommerceUI.resetSale();
    setSaleStage("items");

    saleDraft = [];

    saleProductPickerOpen =
        false;

    saleVariantSelectionProductId =
        null;


    const discount =
        $("saleDiscountInput");

    if (discount) {
        discount.value =
            "0";
    }

    const payment =
        $("salePaymentMethod");

    if (payment) {
        payment.value =
            "";
    }

    const notes =
        $("saleNotesInput");

    if (notes) {
        notes.value =
            "";
    }

    showMessage(
        "saleFormMessage",
        ""
    );

    closeSaleProductPicker();

    renderSaleItems();
    renderSaleSummary();
}


async function openNewSaleModal(
    options = {}
) {
    if (!currentUser) return;
    const generation = sessionGeneration;


    resetSaleDraft();

    await Promise.all([
        loadProducts(),
        loadVariants(false)
    ]);

    if (generation !== sessionGeneration) return;

    if (
        options.productId
    ) {

        const product =
            productsCache.find(
                item =>
                    item.id ===
                    options.productId
            );

        if (
            product &&
            product.is_active !==
                false
        ) {

            saleProductPickerOpen =
                true;

            const picker =
                $("saleProductPicker");

            if (picker) {
                picker.hidden =
                    false;
            }

            const search =
                $("saleProductSearchInput");

            if (search) {
                search.value =
                    "";
            }

            renderSaleProductPicker();

            saleVariantSelectionProductId =
                product.id;

            const list =
                $("saleProductPickerList");

            if (list) {
                list.hidden =
                    true;
            }

            renderSaleVariantPicker(
                product.id
            );
        }
    }

    $("salePendingRetry").hidden = !localStorage.getItem(`mabijufit-pending-sale:${currentUser?.id}`);
    openModal(
        "saleModal"
    );
}


function toggleSaleProductPicker() {

    saleProductPickerOpen =
        !saleProductPickerOpen;

    saleVariantSelectionProductId =
        null;

    const picker =
        $("saleProductPicker");

    if (picker) {

        picker.hidden =
            !saleProductPickerOpen;
        $("saleAddProductButton").setAttribute("aria-expanded", String(saleProductPickerOpen));
    }

    if (
        saleProductPickerOpen
    ) {

        const search =
            $("saleProductSearchInput");

        if (search) {

            search.value =
                "";
        }

        const variantPicker =
            $("saleVariantPicker");

        if (variantPicker) {
            variantPicker.hidden =
                true;
        }

        const list =
            $("saleProductPickerList");

        if (list) {
            list.hidden =
                false;
        }

        renderSaleProductPicker();
    }
    syncSalePickerView();

}


function closeSaleProductPicker() {

    $("saleAddProductButton").setAttribute("aria-expanded", "false");
    saleProductPickerOpen =
        false;

    saleVariantSelectionProductId =
        null;

    const picker =
        $("saleProductPicker");

    if (picker) {
        picker.hidden =
            true;
    }

    const variantPicker =
        $("saleVariantPicker");

    if (variantPicker) {
        variantPicker.hidden =
            true;
    }

    const list =
        $("saleProductPickerList");

    if (list) {
        list.hidden =
            false;
    }
    syncSalePickerView();
    if (!$("saleModal").hidden) $("saleAddProductButton").focus({ preventScroll: true });

}


function renderSaleProductPicker() {
    const search = $("saleProductSearchInput").value.trim().toLocaleLowerCase("pt-BR");
    const rows = productsCache.filter(product => product.is_active !== false && (product.name+" "+(product.sku || "")).toLocaleLowerCase("pt-BR").includes(search))
        .map(product => ({product,stock:getProductVariants(product.id).reduce((sum,v) => sum + CommerceUI.saleStock(v),0)})).filter(row=>row.stock>0);
    $("saleProductPickerList").innerHTML = rows.map(({product,stock}) => `<button type="button" class="sale-product-picker-item" data-sale-select-product="${escapeHtml(product.id)}">
        ${productImageHtml(product.id,"sale-product-picker-image")}<span><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.sku || "Sem SKU")}</small><small>Disponível para esta venda: ${stock}</small></span><strong>${formatCurrency(product.sale_price)}</strong></button>`).join("") || emptyState("Nenhum produto disponível", "Não existem peças disponíveis para adicionar.");
}


function renderSaleVariantPicker(productId) {
    const container = $("saleVariantPicker");
    const product = productsCache.find(item => item.id === productId);
    if (!product) return;
    saleVariantSelectionProductId = productId;
    saleProductPickerOpen = true;
    $("saleProductPicker").hidden = false;
    $("saleProductPickerList").hidden = true;
    container.hidden = false;
    const groups = new Map();
    getProductVariants(productId).forEach(variant => {
        const group = variant.product_color_id;
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(variant);
    });
    container.innerHTML = `<div class="variant-product-heading"><strong>${escapeHtml(product.name)}</strong><button type="button" class="text-button" data-sale-back-picker>‹ Produtos</button></div>
        <p class="field-hint">${formatCurrency(product.sale_price)} · Toque no tamanho para adicionar.</p>
        <div class="variant-color-groups">${[...groups].sort(([a],[b]) => productColorsCache.findIndex(c=>c.id===a)-productColorsCache.findIndex(c=>c.id===b)).map(([group, variants]) => `<section class="variant-color-group"><h3>${productImageHtml(productId,"pc-picker-image",group)} ${escapeHtml(variants[0].colors?.name || "Sem cor")}</h3><div class="variant-size-options">${variants.map(variant => {
            const stock = CommerceUI.saleStock(variant);
            const reserved = saleDraft.find(item => item.variantId === variant.id)?.quantity || 0;
            const available = Math.max(0, stock - reserved);
            return `<button type="button" class="sale-variant-picker-item" data-sale-select-variant="${variant.id}" ${available <= 0 ? "disabled" : ""}><strong>${escapeHtml(variant.sizes?.name || "Único")}</strong><span>${available > 0 ? `${available} disponíveis` : "Indisponível"}</span></button>`;
        }).join("")}</div></section>`).join("") || emptyState("Sem tamanhos disponíveis", "Cadastre cores e tamanhos no produto.")}</div>`;
    syncSalePickerView();
}


function addSaleVariant(variantId) {
    const variant = getOperationalVariants().find(row => row.id === variantId);
    if (!variant) return showMessage("saleFormMessage", "Esta combinação não está disponível para uma nova baixa de estoque.");
    const product = productsCache.find(row => row.id === variant.product_id);
    if (!product) return;
    const original = CommerceUI.saleEdit?.items.find(row => row.product_variant_id === variantId);
    const stock = Number(variant.stock_quantity || 0) + Number(original?.quantity || 0);
    const existing = saleDraft.find(row => row.variantId === variantId);
    if (stock <= (existing?.quantity || 0)) return showMessage("saleFormMessage", "Não há mais peças disponíveis nesta combinação.");
    if (existing) existing.quantity++;
    else saleDraft.push({variantId,productId:product.id,productName:original?.product_name || product.name,
        productImage:getProductColorImage(product.id,variant.product_color_id),
        variantDescription:original?.variant_description || `${variant.colors?.name || "Sem cor"} / ${variant.sizes?.name || "Único"}`,
        colorName:variant.colors?.name || "Sem cor",sizeName:variant.sizes?.name || "Único",quantity:1,stock,
        unitPrice:Number(original?.unit_price ?? product.sale_price ?? 0),unitCost:Number(original?.unit_cost ?? product.cost_price ?? 0)});
    closeSaleProductPicker(); renderSaleItems(); renderSaleSummary();
    showMessage("saleFormMessage", "Produto adicionado à venda.", "success");
}


function renderSaleItems() {
    const container = $("saleItemsList");
    if (!container) return;
    container.innerHTML = saleDraft.length ? saleDraft.map((item,index) => `
        <div class="sale-draft-item commerce-sale-item">
            ${item.productImage ? `<img src="${escapeHtml(item.productImage)}" alt="${escapeHtml(item.productName)}" loading="lazy"/>` : `<div>${iconSvg("camera")}</div>`}
            <div><strong>${escapeHtml(item.productName)}</strong><span>${escapeHtml(item.variantDescription)}</span>
                ${item.inactive ? '<small>Cadastro inativo · pode manter ou devolver as peças desta venda</small>' : ""}
                <label class="commerce-item-price" for="saleUnitPrice${index}">Preço por peça <input id="saleUnitPrice${index}" type="text" inputmode="decimal" data-sale-unit-price="${index}" value="${CommerceUI.decimal(item.unitPrice)}"/></label>
            </div>
            <div><button type="button" aria-label="Diminuir quantidade de ${escapeHtml(item.productName)}" data-sale-decrease="${index}">−</button>
                <input type="number" min="1" max="${item.stock}" step="1" value="${item.quantity}" aria-label="Quantidade de ${escapeHtml(item.productName)}" inputmode="numeric" data-sale-quantity="${index}"/>
                <button type="button" aria-label="Aumentar quantidade de ${escapeHtml(item.productName)}" data-sale-increase="${index}" ${item.quantity >= item.stock ? "disabled" : ""}>+</button></div>
            <strong>${formatCurrency(CommerceUI.cents(item.unitPrice) * item.quantity / 100)}</strong>
            <button type="button" class="icon-button danger" data-sale-remove="${index}" aria-label="Remover ${escapeHtml(item.productName)} da venda">${iconSvg("trash")}</button>
        </div>`).join("") : emptyState("Nenhum produto adicionado", 'Use "+ Adicionar produto" para começar.');
}


function updateSaleItemQuantity(
    index,
    value
) {

    const item =
        saleDraft[index];

    if (!item) {
        return;
    }

    let quantity =
        Number(value);

    if (
        !Number.isInteger(
            quantity
        )
    ) {
        showMessage("saleFormMessage", "Informe uma quantidade inteira.");
        quantity = item.quantity;
    }

    if (
        quantity < 1
    ) {
        quantity =
            1;
    }

    if (
        quantity >
        item.stock
    ) {

        quantity =
            item.stock;

        showMessage(
            "saleFormMessage",
            `A quantidade máxima disponível é ${item.stock}.`
        );
    }

    const focused = document.activeElement;
    const action = ["data-sale-increase", "data-sale-decrease", "data-sale-quantity"].find(name => focused?.hasAttribute(name));
    item.quantity =
        quantity;

    renderSaleItems();
    renderSaleSummary();
    if (action) document.querySelector(`[${action}="${index}"]`)?.focus({ preventScroll: true });
}


function removeSaleItem(
    index
) {

    if (
        index < 0 ||
        index >= saleDraft.length
    ) {
        return;
    }

    saleDraft.splice(
        index,
        1
    );

    renderSaleItems();
    renderSaleSummary();
}


function renderSaleSummary() {
    const totals = CommerceUI.saleTotals();
    $("saleSubtotalValue").textContent = formatCurrency(totals.subtotal);
    $("saleTotalValue").textContent = formatCurrency(totals.total);
    $("saleCartTotal").textContent = formatCurrency(totals.subtotal);
    $("saleContinueButton").disabled = !saleDraft.length || !totals.valid;
    CommerceUI.syncSaleReceipt();
    return totals;
}


// =========================================================
// VENDAS — BANCO
// =========================================================

let salesLoadSequence = 0;

// Usa o que estava registrado na venda, mesmo se o catálogo mudou depois.
// A consulta é paginada e compartilhada por todos os cartões da tela.
async function loadSaleHistoryItems(client, userId) {
    try {
        const { data, error } = await fetchAllRows(() => client.from("sale_items")
            .select("sale_id,product_name,variant_description,quantity")
            .eq("user_id", userId));
        if (error) throw error;
        const groups = new Map();
        for (const item of data) {
            if (!groups.has(item.sale_id)) groups.set(item.sale_id, []);
            groups.get(item.sale_id).push({
                ...item,
                search: salesSearchKey([item.product_name, item.variant_description].join(" "))
            });
        }
        return groups;
    } catch (error) {
        // Uma falha nos itens não deve ocultar as vendas ou invalidar o financeiro.
        console.warn("Falha ao consultar itens das vendas", error?.code);
        return null;
    }
}

async function loadSales() {
    const loadId = ++salesLoadSequence;
    CommerceUI.markLoaded("sale", false);
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);
    const history = currentSection === "sales";
    if (history) {
        saleItemsState = "loading";
        updateSalesSearchFeedback();
    }

    try {
        const [{ data, error }, , groups] = await Promise.all([
            fetchAllRows(() => client
                .from(
                    "sales"
                )
                .select("*")
                .eq(
                    "user_id",
                    userId
                )
                .order(
                    "sale_date",
                    {
                        ascending:
                            false
                    }
                )),
            CommerceUI.loadSaleCredits(),
            history ? loadSaleHistoryItems(client, userId) : null
        ]);

        if (generation !== sessionGeneration || loadId !== salesLoadSequence) return;
        if (error) throw error;

        salesCache = data || [];
        saleItemsBySale = groups || new Map();
        const missingItems = history && !saleItemsBySale.size && salesCache.some(sale => sale.status === "completed");
        saleItemsState = !history ? "idle" : !groups || missingItems ? "error" : "ready";
        CommerceUI.markLoaded("sale", true);

        renderSales();
        updateSalesMetrics();
        CommerceUI.renderBalances();
    } catch (error) {
        if (generation !== sessionGeneration || loadId !== salesLoadSequence) return;
        console.error("Falha em loadSales", error);
        if (history) {
            saleItemsState = "stale";
            updateSalesSearchFeedback();
        }
        showDataLoadError();
    }
}


function updateSalesMetrics() {

    const today =
        todayISO();

    const todaySales =
        salesCache.filter(
            sale =>
                sale.status !==
                    "cancelled" && !sale.cancelled_at &&
                localDateKey(
                    sale.sale_date
                ) === today
        );

    const total =
        todaySales.reduce((sum,sale) => sum + Math.round(Number(sale.total || 0)*100),0)/100;

    if (
        $("salesToday")
    ) {

        $("salesToday")
            .textContent =
            formatCurrency(
                total
            );
    }

    if (
        $("salesOrdersToday")
    ) {

        $("salesOrdersToday")
            .textContent =
            todaySales.length;
    }
}


function saleItemPreview(items, matches) {
    if (!items.length) return "";
    const visible = (matches.length ? matches : items).slice(0, 2);
    const extra = items.length - visible.length;
    return `<span class="sale-item-preview${matches.length ? " has-match" : ""}">
        ${visible.map(item => {
            const quantity = Number(item.quantity);
            const name = String(item.product_name || "").trim() || "Peça sem nome";
            const variant = String(item.variant_description || "").trim();
            return `<span class="sold-item">
                ${quantity > 0 ? `<b class="sold-quantity">${quantity}×</b>` : ""}
                <span class="sold-product">${escapeHtml(name)}${variant ? ` <small>· ${escapeHtml(variant)}</small>` : ""}</span>
            </span>`;
        }).join("")}
        ${extra ? `<small class="sold-more">+ ${extra} ${extra === 1 ? "outro item" : "outros itens"}</small>` : ""}
    </span>`;
}

function renderSaleHistoryCard(sale, items = [], matches = []) {
    const value = CommerceUI.settlement("sale", sale);
    const cancelled = sale.status === "cancelled" || !!sale.cancelled_at;
    const waiting = value.pending > 0 || value.refund_due > 0;
    const status = value.reliable === false ? "Conferir valores" : cancelled ? "CANCELADA" :
        value.refund_due > 0 ? "Valor a devolver" : value.pending > 0 ? "A receber" : "Paga";
    const id = escapeHtml(sale.id), number = escapeHtml(sale.sale_number);
    return `<button type="button" class="sale-card" data-open-sale="${id}"
        aria-label="Ver detalhes da venda #${number}" aria-describedby="sale-summary-${id}">
        <span class="sale-history-body" id="sale-summary-${id}">
            <span class="sale-heading">
                <span class="sale-card-info">
                    <strong>Venda #${number}${sale.customer_name ? " · " + escapeHtml(sale.customer_name) : ""}</strong>
                    <span>${formatLocalDateTime(sale.sale_date)}</span>
                </span>
                <strong class="sale-total">${formatCurrency(sale.total)}</strong>
            </span>
            ${saleItemPreview(items, matches)}
            ${value.pending > 0 ? `<small>Falta receber: ${formatCurrency(value.pending)}</small>` : ""}
            ${value.refund_due > 0 ? `<small>A devolver: ${formatCurrency(value.refund_due)}</small>` : ""}
            ${value.credit_used > 0 ? `<small class="credit-note">Crédito usado: ${formatCurrency(value.credit_used)}</small>` : ""}
            ${value.discount_covered > 0 ? `<small class="credit-note">Crédito no desconto: ${formatCurrency(value.discount_covered)}</small>` : ""}
            <span class="sale-footer">
                <span class="status-badge ${cancelled ? "zero" : waiting ? "low" : "normal"}">${status}</span>
                <small class="sale-details-hint">Ver detalhes →</small>
            </span>
        </span>
    </button>`;
}

function renderSales() {
    filterSales({ target: $("salesSearch") });
}

async function openSaleDetails(id) { return CommerceUI.openDetails("sale", id); }


function openSaleCancellation(id) { return CommerceUI.cancelDocument("sale", id); }

// Cada escrita é confirmada antes de prosseguir. Uma resposta perdida não é
// confundida com rollback: a marca persistida mantém novas tentativas bloqueadas.
async function performSaleCancellation(client, userId, id, reason) {
    const {data,error}=await client.rpc("pc_cancel_sale",{p_sale_id:id,p_reason:reason || null});
    if (error) throw new Error(productOperationError(error));
    if (!data?.sale) throw new Error("Cancelamento não confirmado. Reabra a venda para conferir ou repetir com segurança.");
    return {alreadyCancelled:data.already_cancelled};
}

async function cancelSale(event) {
    event.preventDefault();
    if (saleCancelling || !saleCancellationTarget) return;
    const { id, userId, generation } = saleCancellationTarget;
    if (currentUser?.id !== userId || sessionGeneration !== generation) return;
    saleCancelling = true;
    $("cancelSaleForm").inert = true;
    $("cancelSaleModal").setAttribute("aria-busy", "true");
    setLoading($("cancelSaleConfirm"), true, "Cancelando…");
    let result;
    let failure;
    try {
        result = await performSaleCancellation(sessionClient(userId, generation), userId, id, $("cancelSaleReason").value.trim());
    } catch (error) {
        failure = error;
        console.error("Não foi possível cancelar venda", { saleId: id, error });
    } finally {
        try {
            if (currentUser?.id === userId && sessionGeneration === generation) {
                await Promise.all([loadSales(), loadProducts(), loadStock(), loadFinance()]);
                await loadDashboard();
            }
        } catch (refreshError) {
            console.error("Falha ao atualizar dados após cancelamento", { saleId: id, error: refreshError });
            failure = failure || new Error("A operação terminou, mas a atualização da tela falhou. Recarregue a página para conferir esta venda antes de qualquer nova tentativa.");
        } finally {
            saleCancelling = false;
            $("cancelSaleForm").inert = false;
            $("cancelSaleModal").removeAttribute("aria-busy");
            setLoading($("cancelSaleConfirm"), false);
        }
    }
    if (currentUser?.id !== userId || sessionGeneration !== generation) return;
    if (failure) {
        showMessage("cancelSaleMessage", failure.message);
        $("cancelSaleConfirm").disabled = true;
    } else {
        closeModal("cancelSaleModal");
        await openSaleDetails(id);
        showToast(result.alreadyCancelled ? "Esta venda já estava cancelada. Nenhuma alteração foi feita." : "Venda cancelada.");
    }
}

async function registerSale() { return CommerceUI.saveSale(); }

// =========================================================
// FINANCEIRO
// =========================================================

const financePeriodLabels = {
    today: "Hoje",
    "7days": "Últimos 7 dias",
    "30days": "Últimos 30 dias",
    month: "Este mês",
    all: "Todo o histórico"
};

function parseFinanceAmount(value) {
    let text = String(value ?? "").trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
    if (!text) return NaN;
    // O teclado brasileiro usa vírgula; valores antigos podem usar ponto decimal.
    if (text.includes(",")) text = text.replace(/\./g, "").replace(",", ".");
    if (!/^\d+(?:\.\d+)?$/.test(text)) return NaN;
    const amount = Number(text);
    return Number.isFinite(amount) ? Math.round((amount + Number.EPSILON) * 100) / 100 : NaN;
}

function sumFinanceAmounts(transactions) {
    return transactions.reduce((cents, transaction) => cents + Math.round(Number(transaction.amount || 0) * 100), 0) / 100;
}

function financeTransactionMatches(transaction, payload) {
    return !!transaction && Object.entries(payload).every(([field, value]) => field === "amount"
        ? Math.round(Number(transaction[field]) * 100) === Math.round(value * 100)
        : (transaction[field] ?? null) === value);
}


function getFinanceTransactionsForPeriod() {

    if (
        currentFinancePeriod ===
        "all"
    ) {
        return [...financeCache];
    }

    const today =
        parseLocalDate(
            todayISO()
        );

    const start =
        new Date(today);

    if (
        currentFinancePeriod ===
        "today"
    ) {
        // A data inicial já representa hoje.
    } else if (
        currentFinancePeriod ===
        "7days"
    ) {
        start.setDate(
            start.getDate() - 6
        );
    } else if (
        currentFinancePeriod ===
        "30days"
    ) {
        start.setDate(
            start.getDate() - 29
        );
    } else {
        start.setDate(1);
    }

    return financeCache.filter(
        transaction => {

            const date =
                parseLocalDate(
                    transaction
                        .transaction_date
                );

            return date &&
                date >= start &&
                date <= today;
        }
    );
}


function updateFinanceView() {

    renderFinance();
    updateFinanceMetrics();
    renderSales();
    CommerceUI.renderBalances();
}

let financeLoadSequence = 0;
async function loadFinance() {
    const loadId = ++financeLoadSequence;
    CommerceUI.markLoaded("finance", false);
    const userId = currentUser?.id;
    const generation = sessionGeneration;
    if (!userId) return;
    const client = sessionClient(userId, generation);


    try {
        const {
            data,
            error
        } =
            await fetchAllRows(() => client
                .from(
                    "financial_transactions"
                )
                .select("*")
                .eq(
                    "user_id",
                    userId
                )
                .order(
                    "transaction_date",
                    {
                        ascending:
                            false
                    }
                ));

        if (generation !== sessionGeneration || loadId !== financeLoadSequence) return;
        if (error) throw error;

        financeCache =
            data || [];
        CommerceUI.markLoaded("finance", true);

        updateFinanceView();
    } catch (error) {
        if (generation !== sessionGeneration || loadId !== financeLoadSequence) return;
        console.error("Falha em loadFinance", error);
        showDataLoadError();
    }
}


function updateFinanceMetrics() {
    if (!CommerceUI.financeReliable || !getFinanceTransactionsForPeriod().every(CommerceUI.validEntry)) {
        ["financeIncome","financeExpenses","financeBalance"].forEach(id => { if ($(id)) $(id).textContent = "Conferir valores"; });
        return;
    }

    const transactions =
        getFinanceTransactionsForPeriod();

    const income = sumFinanceAmounts(transactions.filter(transaction => transaction.transaction_type === "income"));
    const expenses = sumFinanceAmounts(transactions.filter(transaction => transaction.transaction_type === "expense"));

    const balance =
        income -
        expenses;

    if (
        $("financeIncome")
    ) {

        $("financeIncome")
            .textContent =
            formatCurrency(
                income
            );
    }

    if (
        $("financeExpenses")
    ) {

        $("financeExpenses")
            .textContent =
            formatCurrency(
                expenses
            );
    }

    if (
        $("financeBalance")
    ) {

        $("financeBalance")
            .textContent =
            formatCurrency(
                balance
            );
    }

    $("financeBalance").className = balance < 0 ? "expense" : "income";

    const periodLabel =
        financePeriodLabels[
            currentFinancePeriod
        ] || "Período selecionado";

    [
        "financeIncomePeriod",
        "financeExpensesPeriod",
        "financeBalancePeriod"
    ].forEach(
        id => {

            if ($(id)) {
                $(id).textContent =
                    periodLabel;
            }
        }
    );
}


function renderFinanceCard(transaction) {
    const income = transaction.transaction_type === "income", kind = CommerceUI.source(transaction), owned = transaction.user_id === currentUser?.id;
    const editable = owned && kind !== "legacy";
    const caption = kind === "sale" ? "Pagamento de uma venda" : kind === "purchase" ? "Pagamento de uma compra" : kind === "manual" ? "Lançamento manual" : "Registro antigo · origem a conferir";
    return `<article class="finance-card"><div><strong>${escapeHtml(transaction.description || "Lançamento")}</strong><span>${escapeHtml(transaction.category || "Sem categoria")}</span>
        <small>${formatLocalDate(transaction.transaction_date)} · ${escapeHtml(formatPaymentMethod(transaction.payment_method))}</small>
        <div class="finance-actions"><small>${caption}</small><div class="finance-action-buttons">
        ${editable ? `<button type="button" class="secondary-button" data-edit-finance="${escapeHtml(transaction.id)}">${kind === "manual" ? "Editar" : "Corrigir pagamento"}</button><button type="button" class="secondary-button danger" data-delete-finance="${escapeHtml(transaction.id)}">Excluir registro</button>` : ""}
        ${owned && kind === "legacy" ? `<button type="button" class="secondary-button" data-edit-finance="${escapeHtml(transaction.id)}">Conferir origem</button>` : ""}
        ${kind === "sale" || kind === "purchase" ? `<button type="button" class="secondary-button" data-commerce-open="${kind}" data-commerce-id="${escapeHtml(transaction.reference_id)}">Ver ${kind === "sale" ? "venda" : "compra"}</button>` : ""}
        </div></div></div><strong class="${income ? "income" : "expense"}">${income ? "+" : "−"} ${Number.isFinite(Number(transaction.amount)) ? formatCurrency(transaction.amount) : "Conferir valor"}</strong></article>`;
}


function renderFinance() {
    filterFinance({ target: $("financeSearch") });
}

function openDeleteFinanceModal(id) { return CommerceUI.openDeleteEntry(id); }

async function deleteManualTransaction(event) { return CommerceUI.deleteEntry(event); }


function openTransactionModal(type = "expense") {
    if (transactionSaving || financeDeleting) return;
    const form = $("transactionForm");
    if (!form) return;
    transactionEditTarget = null;
    form.reset();
    form.querySelectorAll("[data-legacy-payment]").forEach(option => option.remove());
    $("transactionType").value = type;
    $("transactionType").disabled = false;
    CommerceUI.resetEntry();
    if ($("transactionEditHint")) {
        $("transactionEditHint").hidden = true;
        $("transactionEditHint").textContent = "";
    }
    $("transactionDate").value = todayISO();
    $("transactionModalTitle").textContent = "Novo lançamento";
    const button = form.querySelector('[type="submit"]');
    setLoading(button, false);
    button.textContent = "Salvar lançamento";
    form.querySelectorAll("details").forEach(element => { element.open = false; });
    showMessage("transactionFormMessage", "");
    openModal("transactionModal");
}

function openEditTransactionModal(id) { return CommerceUI.editEntry(id); }

async function saveTransaction(event) { return CommerceUI.saveEntry(event); }


// =========================================================
// DASHBOARD
// =========================================================

function getActivityTimestamp(
    value
) {

    if (!value) {
        return 0;
    }

    if (
        typeof value === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(
            value
        )
    ) {
        return parseLocalDate(
            value
        )?.getTime() || 0;
    }

    const timestamp =
        new Date(value)
            .getTime();

    return Number.isNaN(timestamp)
        ? 0
        : timestamp;
}


function renderRecentActivity() {

    const container =
        $("recentActivity");

    if (!container) {
        return;
    }

    const saleActivities =
        salesCache.filter(sale => sale.status !== "cancelled" && !sale.cancelled_at).map(
            sale => ({
                type: "sale",
                icon: "receipt",
                title:
                    `${sale.status === "cancelled" ? "Venda cancelada" : "Venda"} #${sale.sale_number}`,
                detail:
                    `${formatCurrency(sale.total)} · ${formatPaymentMethod(sale.payment_method)}`,
                date:
                    sale.sale_date,
                timestamp:
                    getActivityTimestamp(
                        sale.sale_date
                    )
            })
        );

    const financeActivities =
        financeCache
            .filter(
                transaction =>
                    !(
                        transaction.reference_id &&
                        String(
                            transaction.category ||
                            ""
                        ).toLowerCase() ===
                            "venda"
                    )
            )
            .map(
                transaction => ({
                    type:
                        transaction.transaction_type,
                    icon:
                        transaction.transaction_type ===
                        "income"
                            ? "chart"
                            : "receipt",
                    title:
                        transaction.description ||
                        "Lançamento financeiro",
                    detail:
                        `${transaction.transaction_type === "income" ? "+" : "−"}${formatCurrency(transaction.amount)}`,
                    date:
                        transaction.transaction_date,
                    timestamp:
                        getActivityTimestamp(
                            localDateKey(transaction.created_at) === localDateKey(transaction.transaction_date)
                                ? transaction.created_at
                                : transaction.transaction_date
                        )
                })
            );

    const productActivities =
        productsCache
            .filter(
                product =>
                    product.created_at
            )
            .map(
                product => ({
                    type: "product",
                    icon: "bag",
                    title:
                        product.name,
                    detail:
                        "Produto cadastrado",
                    date:
                        product.created_at,
                    timestamp:
                        getActivityTimestamp(
                            product.created_at
                        )
                })
            );

    const activities = [
        ...saleActivities,
        ...financeActivities,
        ...productActivities
    ]
        .filter(
            activity =>
                activity.timestamp > 0
        )
        .sort(
            (a, b) =>
                b.timestamp -
                a.timestamp
        )
        .slice(0, 6);

    if (!activities.length) {

        container.className =
            "empty-state";

        container.innerHTML = `
            <div class="empty-state-icon">${iconSvg("receipt")}</div>
            <strong>Nenhuma atividade ainda</strong>
            <p>As vendas e movimentações aparecerão aqui.</p>
        `;

        return;
    }

    container.className =
        "activity-list";

    container.innerHTML =
        activities
            .map(
                activity => `
                    <article class="activity-item">
                        <span class="activity-icon ${escapeHtml(activity.type)}" aria-hidden="true">
                            ${iconSvg(activity.icon)}
                        </span>
                        <div class="activity-content">
                            <strong>${escapeHtml(activity.title)}</strong>
                            <span>${escapeHtml(activity.detail)}</span>
                        </div>
                        <time datetime="${escapeHtml(localDateKey(activity.date))}">
                            ${formatLocalDate(activity.date)}
                        </time>
                    </article>
                `
            )
            .join("");
}

async function loadDashboard() {
    if (!currentUser) return;

    const today =
        todayISO();

    const todaySales =
        salesCache.filter(
            sale =>
                sale.status !==
                    "cancelled" && !sale.cancelled_at &&
                localDateKey(
                    sale.sale_date
                ) === today
        );

    const todayRevenue =
        todaySales.reduce((sum,sale) => sum + Math.round(Number(sale.total || 0)*100),0)/100;

    const todayExpenses = sumFinanceAmounts(financeCache.filter(transaction =>
        transaction.transaction_type === "expense" && localDateKey(transaction.transaction_date) === today));

    const lowStock =
        getOperationalVariants().filter(
            variant => {

const stock =
                    Number(
                        variant.stock_quantity ||
                        0
                    );

                const minimum =
                    Number(
                        variant.minimum_stock ??
                        variant.products
                            ?.minimum_stock ??
                        0
                    );

                return (
                    minimum > 0 &&
                    stock <= minimum
                );
            }
        ).length;

    if (
        $("metricSales")
    ) {

        $("metricSales")
            .textContent =
            formatCurrency(
                todayRevenue
            );
    }

    if (
        $("metricOrders")
    ) {

        $("metricOrders")
            .textContent =
            todaySales.length;
    }

    if (
        $("metricLowStock")
    ) {

        $("metricLowStock")
            .textContent =
            lowStock;
    }

    if (
        $("metricExpenses")
    ) {

        $("metricExpenses")
            .textContent =
            formatCurrency(
                todayExpenses
            );
    }

    const todayIncome = sumFinanceAmounts(financeCache.filter(item => item.transaction_type === "income" && localDateKey(item.transaction_date) === today));
    $("metricResult").textContent = formatCurrency(todayIncome - todayExpenses);
    $("metricResult").className = todayIncome - todayExpenses < 0 ? "expense" : "income";
    const attention = getOperationalVariants().filter(item => getStockStatus(item.stock_quantity, item.minimum_stock ?? item.products?.minimum_stock).className !== "normal")
        .sort((a, b) => Number(a.stock_quantity) - Number(b.stock_quantity));
    $("metricLowStock").textContent = attention.length;
    $("dashboardStockAlerts").innerHTML = attention.length ? attention.slice(0, 3).map(item => `
        <button type="button" class="stock-alert-row" data-adjust-stock="${escapeHtml(item.product_id)}">
            <span><strong>${escapeHtml(item.products?.name || "Produto")}</strong><small>${escapeHtml(item.colors?.name || "Sem cor")} · ${escapeHtml(item.sizes?.name || "Sem tamanho")}</small></span>
            <span class="status-badge ${Number(item.stock_quantity) === 0 ? "zero" : "low"}">${Number(item.stock_quantity) === 0 ? "Sem estoque" : `${Number(item.stock_quantity)} un.`}</span>
        </button>`).join("") : (getOperationalVariants().length ? emptyState("Estoque em dia", "Nenhum tamanho disponível precisa de reposição.") : emptyState("Estoque ainda não cadastrado", "Adicione as peças e suas quantidades para acompanhar a reposição.", "new-product", "+ Cadastrar produto"));

    if (!CommerceUI.financeReliable || !financeCache.filter(entry => localDateKey(entry.transaction_date) === today).every(CommerceUI.validEntry)) {
        $("metricExpenses").textContent = "Conferir valores"; $("metricResult").textContent = "Conferir valores";
    }
    renderRecentActivity();
    CommerceUI.renderBalances();
}


// =========================================================
// EVENTOS
// =========================================================

function syncMobileViewport() {
    const viewport = window.visualViewport;
    if (viewport && viewport.scale === 1) {
        document.documentElement.style.setProperty("--app-viewport-height", `${viewport.height}px`);
        document.documentElement.style.setProperty("--app-viewport-top", `${viewport.offsetTop}px`);
    }
}

function bindEvents() {
    CommerceUI.init();
    syncMobileViewport();
    window.visualViewport?.addEventListener("resize", syncMobileViewport, { passive: true });
    window.visualViewport?.addEventListener("scroll", syncMobileViewport, { passive: true });
    bindProductColorEvents();
    $("salePendingRetry").addEventListener("click", CommerceUI.showPending);
    $("togglePassword").addEventListener("click", () => {
        const show = $("password").type === "password";
        $("password").type = show ? "text" : "password";
        $("togglePassword").textContent = show ? "Ocultar" : "Mostrar";
        $("togglePassword").setAttribute("aria-pressed", String(show));
        $("togglePassword").setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha");
    });
    $("productCameraInput").addEventListener("change", handleProductPhotoSelection);
    $("productForm").addEventListener("invalid", event => {
        const panel = event.target.closest("[data-product-panel]");
        if (panel) setProductPanel(panel.dataset.productPanel);
        const details = event.target.closest("details");
        if (details) details.open = true;
    }, true);
    $("saleContinueButton").addEventListener("click", () => {
        if (saleDraft.length) { renderSaleSummary(); setSaleStage("payment"); }
    });
    $("saleBackToItems").addEventListener("click", () => { setSaleStage("items"); $("saleContinueButton").focus(); });
    document.addEventListener("click", async event => {
        const button = event.target.closest("button");
        if (!button) return;
        if (button.dataset.photoProduct) {
            openProductPhotoViewer(button.dataset.photoProduct, button.dataset.photoId,
                button.hasAttribute("data-photo-color") ? button.dataset.photoColor || null : undefined, button);
            return;
        }
        if (button.dataset.photoStep) { stepProductPhoto(button.dataset.photoStep); return; }
        if (button.hasAttribute("data-photo-zoom")) { toggleProductPhotoZoom(); return; }
        if (button.dataset.viewProduct) openProductDetails(button.dataset.viewProduct, button.hasAttribute("data-view-color") ? button.dataset.viewColor || null : undefined);
        if (button.dataset.productPanelTarget) setProductPanel(button.dataset.productPanelTarget);
        if (button.dataset.registration) showRegistration(button.dataset.registration);
        if (button.dataset.productFilter) { productFilter = button.dataset.productFilter; selectFilter("productFilters", "productFilter", productFilter); renderProducts(); }
        if (button.dataset.stockFilter) { stockFilter = button.dataset.stockFilter; selectFilter("stockFilters", "stockFilter", stockFilter); renderStock(); }
        if (button.dataset.financeFilter) { financeFilter = button.dataset.financeFilter; selectFilter("financeFilters", "financeFilter", financeFilter); renderFinance(); }
        if (button.dataset.removePhoto !== undefined) { productPhotosDraft.splice(Number(button.dataset.removePhoto), 1); renderProductPhotoPreview(); }
        if (button.dataset.stockDetail) openStockDetails(button.dataset.stockDetail);
        if (button.dataset.adjustStock) { await CommerceUI.openStockAdjust(button.dataset.adjustStock); return; }
        const action = button.dataset.action;
        if (action === "new-product") openProductModal();
        if (action === "new-sale") await openNewSaleModal();
        if (action === "new-expense") openTransactionModal("expense");
        if (action === "products") showSection("products");
        if (action === "stock" || action === "stock-alerts") {
            stockFilter = "all";
            selectFilter("stockFilters", "stockFilter", stockFilter); showSection("stock");
        }
    });


    // =================================================
    // LOGIN
    // =================================================

    $("loginForm")
        ?.addEventListener(
            "submit",
            handleLogin
        );


    // =================================================
    // LOGOUT
    // =================================================

    $("logoutButton")
        ?.addEventListener(
            "click",
            handleLogout
        );


    // =================================================
    // NAVEGAÇÃO
    // =================================================

    document
        .querySelectorAll(
            "[data-section]"
        )
        .forEach(
            button => {

                button.addEventListener(
                    "click",
                    () => {

                        const section =
                            button.dataset
                                .section;

                        if (
                            section
                        ) {

                            showSection(
                                section
                            );
                        }
                    }
                );
            }
        );


    // =================================================
    // BOTÕES NOVOS
    // =================================================

    $("newProductButton")
        ?.addEventListener(
            "click",
            event => {

                event.preventDefault();
                event.stopPropagation();

                openProductModal();
            }
        );


    $("newSaleButton")
        ?.addEventListener(
            "click",
            event => {

                event.preventDefault();
                event.stopPropagation();

                openNewSaleModal();
            }
        );


    $("newTransactionButton")
        ?.addEventListener(
            "click",
            event => {

                event.preventDefault();
                event.stopPropagation();

                openTransactionModal();
            }
        );


    $("newCategoryButton")
        ?.addEventListener(
            "click",
            event => {

                event.preventDefault();
                event.stopPropagation();

                openCategoryModal();
            }
        );


    $("newColorButton")
        ?.addEventListener(
            "click",
            event => {

                event.preventDefault();
                event.stopPropagation();

                openColorModal();
            }
        );


    $("newSizeButton")
        ?.addEventListener(
            "click",
            event => {

                event.preventDefault();
                event.stopPropagation();

                openSizeModal();
            }
        );

    // =================================================
    // INTERFACE DE VENDA (ESTRUTURA ÚNICA NO HTML)
    // =================================================

    $("saleAddProductButton")
        ?.addEventListener(
            "click",
            toggleSaleProductPicker
        );

    $("saleClosePickerButton")
        ?.addEventListener(
            "click",
            closeSaleProductPicker
        );

    $("saleProductSearchInput")
        ?.addEventListener(
            "input",
            renderSaleProductPicker
        );

    $("saleDiscountInput")
        ?.addEventListener(
            "input",
            renderSaleSummary
        );

    $("saleRegisterButton")
        ?.addEventListener(
            "click",
            registerSale
        );


    // =================================================
    // FORMULÁRIOS
    // =================================================

    $("productForm")
        ?.addEventListener(
            "submit",
            saveProduct
        );

    $("categoryForm")
        ?.addEventListener(
            "submit",
            event => submitAuxiliaryForm(event, saveCategory)
        );

    $("colorForm")
        ?.addEventListener(
            "submit",
            event => submitAuxiliaryForm(event, saveColor)
        );

    $("sizeForm")
        ?.addEventListener(
            "submit",
            event => submitAuxiliaryForm(event, saveSize)
        );

    $("transactionForm")
        ?.addEventListener(
            "submit",
            saveTransaction
        );


    // =================================================
    // FOTOS
    // =================================================

    $("productPhotoInput")
        ?.addEventListener(
            "change",
            handleProductPhotoSelection
        );


    // =================================================
    // COLOR PICKER
    // =================================================

    $("colorHex")
        ?.addEventListener(
            "input",
            syncColorPreview
        );

    $("colorHexText")?.addEventListener("input", syncColorHexInput);
    ["R", "G", "B"].forEach(channel => {
        [$("color" + channel), $("color" + channel + "Range")].forEach(input => {
            input.addEventListener("input", event => syncColorRGB(channel, event.target));
        });
    });


    // =================================================
    // CORES E TAMANHOS
    // =================================================

    // =================================================
    // FECHAMENTO DE MODAIS
    // =================================================

    document.addEventListener(
        "click",
        event => {

            const closeButton =
                event.target.closest(
                    "[data-close-modal]"
                );

            if (
                closeButton
            ) {
                if ($(closeButton.dataset.closeModal)?.querySelector('form[aria-busy="true"]')) return;

                event.preventDefault();
                event.stopPropagation();

                closeModal(
                    closeButton
                        .dataset
                        .closeModal
                );

                return;
            }

            const modal =
                event.target.closest(
                    ".modal"
                );

            if (
                modal &&
                event.target ===
                    modal
            ) {

                closeModal(
                    modal.id
                );
            }
        }
    );


    // =================================================
    // CATEGORIAS / CORES / TAMANHOS
    // =================================================

    document.addEventListener(
        "click",
        event => {

            const editCategory =
                event.target.closest(
                    "[data-edit-category]"
                );

            if (
                editCategory
            ) {

                const category =
                    categoriesCache.find(
                        item =>
                            item.id ===
                            editCategory
                                .dataset
                                .editCategory
                    );

                if (
                    category
                ) {

                    openCategoryModal(
                        category
                    );
                }

                return;
            }

            const deleteCategoryButton =
                event.target.closest(
                    "[data-delete-category]"
                );

            if (
                deleteCategoryButton
            ) {

                deleteCategory(
                    deleteCategoryButton
                        .dataset
                        .deleteCategory
                );

                return;
            }

            const editColor =
                event.target.closest(
                    "[data-edit-color]"
                );

            if (
                editColor
            ) {

                const color =
                    colorsCache.find(
                        item =>
                            item.id ===
                            editColor
                                .dataset
                                .editColor
                    );

                if (
                    color
                ) {

                    openColorModal(
                        color
                    );
                }

                return;
            }

            const deleteColorButton =
                event.target.closest(
                    "[data-delete-color]"
                );

            if (
                deleteColorButton
            ) {

                deleteColor(
                    deleteColorButton
                        .dataset
                        .deleteColor
                );

                return;
            }

            const editSize =
                event.target.closest(
                    "[data-edit-size]"
                );

            if (
                editSize
            ) {

                const size =
                    sizesCache.find(
                        item =>
                            item.id ===
                            editSize
                                .dataset
                                .editSize
                    );

                if (
                    size
                ) {

                    openSizeModal(
                        size
                    );
                }

                return;
            }

            const deleteSizeButton =
                event.target.closest(
                    "[data-delete-size]"
                );

            if (
                deleteSizeButton
            ) {

                deleteSize(
                    deleteSizeButton
                        .dataset
                        .deleteSize
                );

                return;
            }


            // =================================================
            // VENDA RÁPIDA
            // =================================================

            const quickSellButton =
                event.target.closest(
                    "[data-quick-sell-product]"
                );

            if (
                quickSellButton
            ) {

                event.preventDefault();
                event.stopPropagation();

                openQuickSale(
                    quickSellButton
                        .dataset
                        .quickSellProduct
                );

                return;
            }


            // =================================================
            // EDIÇÃO PELO BOTÃO
            // =================================================

            const editProductButton =
                event.target.closest(
                    "[data-edit-product-button]"
                );

            if (
                editProductButton
            ) {

                event.preventDefault();
                event.stopPropagation();

                const product =
                    productsCache.find(
                        item =>
                            item.id ===
                            editProductButton
                                .dataset
                                .editProductButton
                    );

                if (
                    product
                ) {

                    openProductModal(
                        product
                    );
                }

                return;
            }


            const toggleProductButton =
                event.target.closest(
                    "[data-toggle-product]"
                );

            if (
                toggleProductButton
            ) {

                toggleProductActive(
                    toggleProductButton
                        .dataset
                        .toggleProduct
                );

                return;
            }


            const deleteProductButton =
                event.target.closest(
                    "[data-delete-product]"
                );

            if (
                deleteProductButton
            ) {

                deleteProduct(
                    deleteProductButton
                        .dataset
                        .deleteProduct
                );

                return;
            }


            // =================================================
            // VENDAS
            // =================================================

            const selectProduct =
                event.target.closest(
                    "[data-sale-select-product]"
                );

            if (
                selectProduct
            ) {

                const productId =
                    selectProduct
                        .dataset
                        .saleSelectProduct;

                saleVariantSelectionProductId =
                    productId;

                const list =
                    $("saleProductPickerList");

                if (list) {
                    list.hidden =
                        true;
                }

                renderSaleVariantPicker(
                    productId
                );

                return;
            }

            const selectVariant =
                event.target.closest(
                    "[data-sale-select-variant]"
                );

            if (
                selectVariant
            ) {

                addSaleVariant(
                    selectVariant
                        .dataset
                        .saleSelectVariant
                );

                return;
            }

            const backPicker =
                event.target.closest(
                    "[data-sale-back-picker]"
                );

            if (
                backPicker
            ) {
                saleVariantSelectionProductId = null;
                syncSalePickerView();

                const list =
                    $("saleProductPickerList");

                if (list) {
                    list.hidden =
                        false;
                }

                const variantPicker =
                    $("saleVariantPicker");

                if (
                    variantPicker
                ) {

                    variantPicker.hidden =
                        true;
                }

                return;
            }

            const decrease =
                event.target.closest(
                    "[data-sale-decrease]"
                );

            if (
                decrease
            ) {

                const index =
                    Number(
                        decrease.dataset
                            .saleDecrease
                    );

                const item =
                    saleDraft[index];

                if (
                    item
                ) {

                    updateSaleItemQuantity(
                        index,
                        item.quantity -
                        1
                    );
                }

                return;
            }

            const increase =
                event.target.closest(
                    "[data-sale-increase]"
                );

            if (
                increase
            ) {

                const index =
                    Number(
                        increase.dataset
                            .saleIncrease
                    );

                const item =
                    saleDraft[index];

                if (
                    item
                ) {

                    updateSaleItemQuantity(
                        index,
                        item.quantity +
                        1
                    );
                }

                return;
            }

            const removeSale =
                event.target.closest(
                    "[data-sale-remove]"
                );

            if (
                removeSale
            ) {

                removeSaleItem(
                    Number(
                        removeSale.dataset
                            .saleRemove
                    )
                );

                return;
            }
        }
    );


    // =================================================
    // QUANTIDADE DA VENDA
    // =================================================

    document.addEventListener(
        "change",
        event => {

            const input =
                event.target.closest(
                    "[data-sale-quantity]"
                );

            if (!input) {
                return;
            }

            updateSaleItemQuantity(
                Number(
                    input.dataset
                        .saleQuantity
                ),
                input.value
            );
        }
    );


    // =================================================
    // BUSCAS
    // =================================================

    $("productSearch")
        ?.addEventListener(
            "input",
            filterProducts
        );

    $("stockSearch")
        ?.addEventListener(
            "input",
            filterStock
        );

    $("salesSearch")
        ?.addEventListener(
            "input",
            filterSales
        );
    $("retrySaleItems")?.addEventListener("click", loadSales);

    $("financeSearch")
        ?.addEventListener(
            "input",
            filterFinance
        );

    $("financePeriod")
        ?.addEventListener(
            "change",
            event => {

                currentFinancePeriod =
                    event.target.value ||
                    "month";


                updateFinanceView();
            }
        );

    $("deleteFinanceForm").addEventListener("submit", deleteManualTransaction);
    $("cancelSaleForm").addEventListener("submit", cancelSale);
    $("saleDetailsContent").addEventListener("click", event => {
        const button = event.target.closest("[data-cancel-sale]");
        if (button) openSaleCancellation(button.dataset.cancelSale, button.dataset.saleNumber);
    });
    $("cancelSaleBack").addEventListener("click", () => {
        if (saleCancelling) return;
        const id = saleCancellationTarget?.id;
        closeModal("cancelSaleModal");
        if (id) openSaleDetails(id);
    });
    for (const list of [$("salesList"), $("financeList")]) {
        list.addEventListener("click", event => {
            const button = event.target.closest("[data-open-sale]");
            if (button) openSaleDetails(button.dataset.openSale);
        });
    }
    $("financeList").addEventListener("click", event => {
        const button = event.target.closest("[data-edit-finance], [data-delete-finance]");
        if (button?.dataset.editFinance) openEditTransactionModal(button.dataset.editFinance);
        if (button?.dataset.deleteFinance) openDeleteFinanceModal(button.dataset.deleteFinance);
    });

    document.addEventListener("keydown", event => {
        const modal = document.querySelector(".modal:not([hidden])");
        if (!modal) return;
        if (modal.id === "productPhotoModal" && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
            event.preventDefault(); stepProductPhoto(event.key === "ArrowLeft" ? -1 : 1); return;
        }
        if (event.key === "Escape") {
            event.preventDefault();
            if (modal.querySelector('form[aria-busy="true"]')) return;
            if (modal.id === "saleModal" && saleProductPickerOpen) { closeSaleProductPicker(); $("saleAddProductButton").focus(); return; }
            closeModal(modal.id);
        }
        if (event.key !== "Tab") return;
        const elements = [...modal.querySelectorAll(
            'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"], summary'
        )].filter(element => element.getClientRects().length && !element.closest("[inert]") && (!element.closest("details:not([open])") || element.matches("summary")));
        const first = elements[0];
        const last = elements[elements.length - 1];
        if (!first) { event.preventDefault(); return; }
        if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
            event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
            event.preventDefault(); first.focus();
        }
    });
}


// =========================================================
// FILTROS
// =========================================================

function filterProducts(
    event
) {

    const search =
        event.target.value
            .toLowerCase()
            .trim();

    const filtered =
        productsCache.filter(
            product => {
                if (productFilter === "active" && product.is_active === false) return false;
                if (productFilter === "inactive" && product.is_active !== false) return false;

                const name =
                    String(
                        product.name ||
                        ""
                    )
                        .toLowerCase();

                const sku =
                    String(
                        product.sku ||
                        ""
                    )
                        .toLowerCase();

                return (
                    name.includes(
                        search
                    ) ||
                    sku.includes(
                        search
                    )
                );
            }
        );

    renderProductCollection(
        filtered
    );
}


function renderProductCollection(
    products
) {

    const container =
        $("productsList");

    if (!container) {
        return;
    }

    if (
        !products.length
    ) {

        container.innerHTML = emptyState("Nenhum produto encontrado", "Cadastre uma peça ou ajuste a busca e os filtros.", "new-product", "+ Cadastrar produto");

        return;
    }

    container.innerHTML =
        products
            .map(
                renderProductCard
            )
            .join("");
}


function filterStock(event) {
    const search = event.target.value.toLocaleLowerCase().trim();
    const filtered = stockProductSummaries().filter(s => {
        if (stockFilter === "low" && !s.low) return false;
        if (stockFilter === "zero" && !s.zero) return false;
        if (stockFilter === "normal" && (s.low || s.zero)) return false;
        return [s.product.name, ...s.groups.map(g => g.colors?.name || "Sem cor"), ...s.sizes.map(size => size.name)].join(" ").toLocaleLowerCase().includes(search);
    });
    renderStockCollection(filtered);
}

function renderStockCollection(products) {
    const container = $("stockList");
    if (!container) return;
    container.innerHTML = products.length ? products.map(renderStockCard).join("") :
        emptyState("Nenhum produto encontrado", "Ajuste os filtros ou cadastre uma peça.", "products", "Ver produtos");
}


function salesSearchKey(value) {
    return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function salesHasTerm(text, term) {
    // "camisa M" deve encontrar o tamanho M, e não o M de "camisa".
    if (/^(?:p{1,3}|m|g{1,4}|x{1,3}g|g\d+|u)$/.test(term)) {
        return (" " + text + " ").includes(" " + term + " ");
    }
    return text.includes(term);
}

function updateSalesSearchFeedback(search = "", count = 0) {
    const group = $("salesSearchFeedback");
    if (!group) return;
    const error = saleItemsState === "error" || saleItemsState === "stale";
    let message = "";
    if (saleItemsState === "loading") message = "Atualizando vendas e peças…";
    else if (saleItemsState === "stale") message = "Não foi possível atualizar as vendas. A lista pode estar desatualizada.";
    else if (saleItemsState === "error") message = "As vendas foram carregadas, mas a busca por peças está indisponível.";
    else if (search && count) message = count === 1 ? "1 venda encontrada" : `${count} vendas encontradas`;
    group.hidden = !message;
    group.classList.toggle("warning", error);
    $("retrySaleItems").hidden = !error;
    $("salesSearchStatus").textContent = message;
}

function filterSales(event) {
    const container = $("salesList");
    if (!container) return;
    const raw = event.target.value.trim();
    const search = salesSearchKey(raw);
    const terms = search ? search.split(" ") : [];
    const byNumber = /^#\s*\d+$/.test(raw);
    const byDate = /^\d{1,2}\/\d{1,2}(?:\/\d{1,4})?$/.test(raw);
    const cards = [];

    for (const sale of salesCache) {
        const items = saleItemsBySale.get(sale.id) || [];
        let matches = [];
        if (byNumber) {
            if (String(sale.sale_number) !== search) continue;
        } else if (byDate) {
            if (!formatLocalDate(sale.sale_date).includes(raw)) continue;
        } else if (terms.length) {
            const header = salesSearchKey([sale.sale_number, sale.customer_name, sale.notes,
                formatPaymentMethod(sale.payment_method), formatLocalDate(sale.sale_date)].join(" "));
            const missing = terms.filter(term => !salesHasTerm(header, term));
            // Pode combinar a cliente com uma peça. Nome, cor e tamanho devem
            // pertencer à mesma linha para não cruzar produtos diferentes.
            const itemTerms = missing.length ? missing : terms;
            matches = items.filter(item => itemTerms.every(term => salesHasTerm(item.search, term)));
            if (missing.length && !matches.length) continue;
        }
        cards.push(renderSaleHistoryCard(sale, items, matches));
    }

    updateSalesSearchFeedback(search, cards.length);
    if (cards.length) container.innerHTML = cards.join("");
    else if (saleItemsState === "loading") container.replaceChildren();
    else if (search && saleItemsState === "error") container.replaceChildren();
    else if (search) container.innerHTML = emptyState("Nenhuma venda encontrada", "Tente parte do nome da peça, da cliente ou o número da venda.");
    else container.innerHTML = emptyState("Nenhuma venda encontrada", "Registre uma venda para começar.", "new-sale", "+ Nova venda");
}


function filterFinance(
    event
) {

    const search =
        event.target.value
            .toLowerCase()
            .trim();

    const filtered =
        getFinanceTransactionsForPeriod()
            .filter(
            transaction => {
                if (financeFilter !== "all" && transaction.transaction_type !== financeFilter) return false;

                const text =
                    [
                        transaction.description,
                        transaction.category
                    ]
                        .filter(
                            Boolean
                        )
                        .join(" ")
                        .toLowerCase();

                return text.includes(
                    search
                );
            }
        );

    const container =
        $("financeList");

    if (!container) {
        return;
    }

    if (
        !filtered.length
    ) {

        container.innerHTML = emptyState("Nenhum lançamento encontrado", "Confira o período ou registre uma entrada ou saída.", "new-expense", "+ Lançamento");

        return;
    }

    container.innerHTML =
        filtered
            .map(
                renderFinanceCard
            )
            .join("");
}


// =========================================================
// CARREGAMENTO
// =========================================================

async function loadProductsPage() {

    await Promise.all([
        loadCategories(),
        loadColors(),
        loadSizes(),
        loadProducts(),
        loadVariants(false)
    ]);

    renderProducts();
}


async function loadInitialData() {

    await Promise.all([
        loadUserProfile(),
        loadCategories(),
        loadColors(),
        loadSizes(),
        loadProducts(),
        loadVariants(false),
        loadSales(),
        loadFinance()
    ]);

    await loadDashboard();
    await CommerceUI.loadPurchases();
}


// =========================================================
// SESSÃO
// =========================================================

async function checkSession() {
    const revision = authRevision;

    try {

        const {
            data,
            error
        } =
            await supabaseClient
                .auth
                .getSession();

        if (revision !== authRevision) return;

        if (error) {
            throw error;
        }

        if (
            data?.session?.user
        ) {

            await showApplication(
                data.session.user
            );

        } else {

            const loginScreen =
                $("loginScreen");

            const appScreen =
                $("appScreen");

            if (loginScreen) {
                loginScreen.hidden =
                    false;
            }

            if (appScreen) {
                appScreen.hidden =
                    true;
            }
        }

    } catch (
        error
    ) {

        console.error(
            "Erro ao verificar sessão:",
            error
        );

        showMessage("loginMessage", "Não foi possível recuperar a sessão. Verifique a conexão e entre novamente.");
        const loginScreen =
            $("loginScreen");

        const appScreen =
            $("appScreen");

        if (loginScreen) {
            loginScreen.hidden =
                false;
        }

        if (appScreen) {
            appScreen.hidden =
                true;
        }
    }
}


// =========================================================
// INICIALIZAÇÃO
// =========================================================

document.addEventListener(
    "DOMContentLoaded",
    async () => {

        console.log(
            "MabijuFit iniciando..."
        );

        if (
            typeof supabaseClient === "undefined" || !supabaseClient
        ) {

            console.error(
                "supabaseClient não encontrado."
            );

            showMessage(
                "loginMessage",
                "Erro de conexão com o sistema."
            );

            return;
        }

        /*
         * PRIMEIRO:
         * todos os modais começam fechados.
         *
         * Isso corrige o problema em que o productModal
         * aparecia indevidamente ao navegar para Financeiro.
         */

        initializeModals();

        /*
         * SEGUNDO:
         * somente agora registramos os listeners.
         */

        bindEvents();

        /*
         * Listener de autenticação.
         */

        supabaseClient.auth.onAuthStateChange((event, session) => {
            const revision = ++authRevision;
            if (event === "SIGNED_OUT") {
                resetSessionState();
                return;
            }
            if (session?.user) {
                // O callback deve liberar o lock do Auth antes de consultar dados.
                setTimeout(() => {
                    if (revision !== authRevision) return;
                    showApplication(session.user).catch(error => {
                        console.error("Erro ao iniciar sessão:", error);
                        alert("Não foi possível carregar os dados. Atualize a página.");
                    });
                }, 0);
            }
        });

        /*
         * Finalmente verifica a sessão existente.
         */

        await checkSession();
    }
);
