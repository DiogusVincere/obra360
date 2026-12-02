// Protótipo navegável da Fase A (Brief G-02) — fora de src/, sem banco.
// Todos os dados abaixo são estritamente DEMONSTRATIVOS (AGENTS.md §3).

const APP_NAME = 'Obra360'

const THEME_PRESETS = {
  dark: {
    key: 'dark',
    orgName: 'Construtora Modelo (DEMONSTRATIVO)',
    initials: 'CM',
    color: '#1B4332',
  },
  light: {
    key: 'light',
    orgName: 'Atelier Solar Obras (DEMONSTRATIVO)',
    initials: 'AS',
    color: '#F2C94C',
  },
  blue: {
    key: 'blue',
    orgName: 'Norte Sul Engenharia (DEMONSTRATIVO)',
    initials: 'NS',
    color: '#1E3A5F',
  },
}

// --- Utilitários WCAG 2.1 (luminância relativa e contraste) ---

function hexToRgb(hex) {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return [27, 67, 50]
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(hexA, hexB) {
  const l1 = Math.max(relativeLuminance(hexA), relativeLuminance(hexB))
  const l2 = Math.min(relativeLuminance(hexA), relativeLuminance(hexB))
  return (l1 + 0.05) / (l2 + 0.05)
}

function deriveBrandInk(hex) {
  if (contrastRatio(hex, '#FFFFFF') >= 4.5) return hex
  let [r, g, b] = hexToRgb(hex)
  for (let i = 0; i < 60; i += 1) {
    r *= 0.92
    g *= 0.92
    b *= 0.92
    const candidate = `#${[r, g, b]
      .map((n) => Math.max(0, Math.round(n)).toString(16).padStart(2, '0'))
      .join('')}`
    if (contrastRatio(candidate, '#FFFFFF') >= 4.6) {
      return candidate
    }
  }
  return '#111827'
}

function mixWithWhite(hex, weight = 0.09) {
  const [r, g, b] = hexToRgb(hex)
  const mix = (c) => Math.round(255 * (1 - weight) + c * weight)
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`
}

let readoutTimer = 0

function applyBrandTheme(hex, orgName, initials, presetKey = null) {
  const root = document.documentElement
  const whiteContrast = contrastRatio('#FFFFFF', hex)
  const darkContrast = contrastRatio('#111827', hex)
  const onPrimary = whiteContrast >= darkContrast ? '#FFFFFF' : '#111827'
  const onPrimaryRatio = Math.max(whiteContrast, darkContrast)
  const ink = deriveBrandInk(hex)
  const inkRatio = contrastRatio(ink, '#FFFFFF')
  const barColor = contrastRatio(hex, '#E2E8F0') >= 3.0 ? hex : ink

  root.style.setProperty('--brand-primary', hex)
  root.style.setProperty('--brand-on-primary', onPrimary)
  root.style.setProperty('--brand-ink', ink)
  root.style.setProperty('--brand-soft', mixWithWhite(hex, 0.09))
  root.style.setProperty('--brand-bar', barColor)

  const orgNameEl = document.getElementById('org-name')
  const orgLogoEl = document.getElementById('org-logo')
  const readoutEl = document.getElementById('contrast-readout')
  const pickerEl = document.getElementById('custom-brand-color')

  if (orgNameEl && orgName) orgNameEl.textContent = orgName
  if (orgLogoEl && initials) orgLogoEl.textContent = initials
  if (pickerEl) pickerEl.value = hex.toLowerCase()
  if (readoutEl) {
    const checks = [
      { label: 'Texto do botão', ratio: onPrimaryRatio, min: 4.5 },
      { label: `Texto da marca s/ branco (${ink.toUpperCase()})`, ratio: inkRatio, min: 4.5 },
      { label: 'Barra de progresso s/ trilha', ratio: contrastRatio(barColor, '#E2E8F0'), min: 3.0 },
      { label: 'Borda do botão s/ branco', ratio: contrastRatio(ink, '#FFFFFF'), min: 3.0 },
    ]
    window.clearTimeout(readoutTimer)
    readoutTimer = window.setTimeout(() => {
      readoutEl.replaceChildren(
        ...checks.map((c) => {
          const ok = c.ratio >= c.min
          const span = document.createElement('span')
          span.className = ok ? 'contrast-chip' : 'contrast-chip contrast-chip--fail'
          span.textContent = `${c.label}: ${c.ratio.toFixed(2).replace('.', ',')}:1 (mín. ${String(c.min).replace('.', ',')}) ${ok ? '✓' : '✗'}`
          return span
        }),
      )
    }, 150)
  }

  document.querySelectorAll('[data-theme-preset]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.themePreset === presetKey ? 'true' : 'false')
  })
}

// --- Gerador leve de imagens SVG demonstrativas (zero dependência externa) ---

function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function makeDemoPhotoSvg({ title, subtitle, bgA, bgB, motif, variantLabel, isHidden }) {
  const motifMarkup =
    motif === 'rebar'
      ? '<g stroke="#f8fafc" stroke-opacity="0.35" stroke-width="4"><line x1="60" y1="40" x2="60" y2="260"/><line x1="120" y1="40" x2="120" y2="260"/><line x1="180" y1="40" x2="180" y2="260"/><line x1="240" y1="40" x2="240" y2="260"/><line x1="300" y1="40" x2="300" y2="260"/><line x1="40" y1="90" x2="360" y2="90"/><line x1="40" y1="150" x2="360" y2="150"/><line x1="40" y1="210" x2="360" y2="210"/></g>'
      : motif === 'pipes'
        ? '<g fill="none" stroke="#f8fafc" stroke-opacity="0.4" stroke-width="10" stroke-linecap="round"><path d="M50 70 H190 V220 H340"/><path d="M120 260 V130 H320"/></g>'
        : motif === 'waterproof'
          ? '<g fill="none" stroke="#f8fafc" stroke-opacity="0.35" stroke-width="6"><path d="M30 180 Q90 150 150 180 T270 180 T390 180"/><path d="M30 220 Q90 190 150 220 T270 220 T390 220"/><rect x="40" y="60" width="320" height="80" rx="6"/></g>'
          : '<g fill="none" stroke="#f8fafc" stroke-opacity="0.35" stroke-width="5"><rect x="48" y="80" width="120" height="140"/><rect x="168" y="55" width="170" height="165"/><line x1="20" y1="220" x2="380" y2="220"/></g>'

  const hiddenPill = isHidden
    ? '<rect x="18" y="18" width="142" height="26" rx="13" fill="#0f766e"/><text x="89" y="35" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-size="12" font-weight="700">SERVIÇO OCULTO</text>'
    : ''

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgA}"/>
        <stop offset="100%" stop-color="${bgB}"/>
      </linearGradient>
    </defs>
    <rect width="400" height="300" fill="url(#g)"/>
    ${motifMarkup}
    ${hiddenPill}
    <rect x="0" y="214" width="400" height="86" fill="#0f172a" fill-opacity="0.72"/>
    <text x="18" y="242" fill="#ffffff" font-family="system-ui,sans-serif" font-size="16" font-weight="700">${escapeXml(title)}</text>
    <text x="18" y="264" fill="#e2e8f0" font-family="system-ui,sans-serif" font-size="12">${escapeXml(subtitle)}</text>
    <text x="18" y="285" fill="#fde047" font-family="system-ui,sans-serif" font-size="11" font-weight="700">FOTO DEMONSTRATIVA · ${escapeXml(variantLabel)}</text>
  </svg>`

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`
}

// --- Dados DEMONSTRATIVOS (fictícios, baseados no exemplo §16.3 = 44%) ---

const DEMO_PROJECTS = [
  {
    id: 'obra-modelo-demo',
    name: 'Residência Modelo (DEMONSTRATIVO)',
    address: 'Jardim Europa · Campinas/SP',
    status: 'Em andamento',
    statusVariant: 'progress',
    publishedPercent: 44,
    publishedAt: '28/11/2026',
    startDate: '10/08/2026',
    forecastDate: '20/07/2027',
    rtName: 'Eng. Responsável (DEMONSTRATIVO) · CREA-XX 000000',
    description:
      'Construção de residência unifamiliar térrea de 185 m². Acompanhe aqui o avanço publicado, etapas validadas, fotos e documentos autorizados.',
    cover: makeDemoPhotoSvg({
      title: 'Residência Modelo',
      subtitle: 'Vista frontal — Supraestrutura em andamento',
      bgA: '#1e3a5f',
      bgB: '#2d6a4f',
      motif: 'house',
      variantLabel: 'CAPA',
      isHidden: false,
    }),
    lastUpdateSummary: 'Concretagem dos pilares do térreo concluída e conferida · 28/11/2026',
    wbs: [
      {
        id: 'grp-infra',
        name: 'Infraestrutura e fundações',
        percent: 100,
        services: [
          {
            id: 'srv-estacas',
            name: 'Estacas escavadas',
            statusKey: 'validated',
            statusLabel: 'Validado pelo engenheiro',
            percent: 100,
            isHiddenWork: true,
            photoCount: 1,
          },
          {
            id: 'srv-baldrame',
            name: 'Vigas baldrame',
            statusKey: 'validated',
            statusLabel: 'Validado pelo engenheiro',
            percent: 100,
            isHiddenWork: true,
            photoCount: 1,
          },
          {
            id: 'srv-imperm',
            name: 'Impermeabilização do baldrame',
            statusKey: 'validated',
            statusLabel: 'Validado pelo engenheiro',
            percent: 100,
            isHiddenWork: true,
            photoCount: 1,
          },
        ],
      },
      {
        id: 'grp-supra',
        name: 'Supraestrutura',
        percent: 60,
        services: [
          {
            id: 'srv-pilares',
            name: 'Armação dos pilares do pavimento térreo',
            statusKey: 'validated',
            statusLabel: 'Validado pelo engenheiro',
            percent: 100,
            isHiddenWork: true,
            photoCount: 1,
          },
          {
            id: 'srv-vigas',
            name: 'Armação das vigas superiores',
            statusKey: 'progress',
            statusLabel: 'Em execução',
            percent: 60,
            isHiddenWork: true,
            photoCount: 1,
          },
          {
            id: 'srv-laje',
            name: 'Laje de cobertura',
            statusKey: 'idle',
            statusLabel: 'Não iniciado',
            percent: 0,
            isHiddenWork: false,
            photoCount: 0,
          },
        ],
      },
      {
        id: 'grp-alvenaria',
        name: 'Alvenaria e vedações',
        percent: 40,
        services: [
          {
            id: 'srv-alvenaria-ext',
            name: 'Paredes externas e vergas',
            statusKey: 'done',
            statusLabel: 'Concluído',
            percent: 100,
            isHiddenWork: false,
            photoCount: 1,
          },
          {
            id: 'srv-alvenaria-int',
            name: 'Paredes internas dos quartos',
            statusKey: 'awaiting',
            statusLabel: 'Aguardando conferência',
            percent: 100,
            isHiddenWork: false,
            photoCount: 0,
          },
          {
            id: 'srv-encunhamento',
            name: 'Encunhamento',
            statusKey: 'idle',
            statusLabel: 'Não iniciado',
            percent: 0,
            isHiddenWork: false,
            photoCount: 0,
          },
        ],
      },
      {
        id: 'grp-eletrica',
        name: 'Instalações elétricas',
        percent: 20,
        services: [
          {
            id: 'srv-eletrodutos',
            name: 'Eletrodutos e caixas embutidas',
            statusKey: 'progress',
            statusLabel: 'Em execução',
            percent: 40,
            isHiddenWork: true,
            photoCount: 1,
          },
          {
            id: 'srv-quadro',
            name: 'Quadro de distribuição e cabeamento',
            statusKey: 'idle',
            statusLabel: 'Não iniciado',
            percent: 0,
            isHiddenWork: false,
            photoCount: 0,
          },
        ],
      },
      {
        id: 'grp-hidro',
        name: 'Instalações hidrossanitárias',
        percent: 10,
        services: [
          {
            id: 'srv-esgoto',
            name: 'Tubulação de esgoto sob o piso',
            statusKey: 'validated',
            statusLabel: 'Validado pelo engenheiro',
            percent: 100,
            isHiddenWork: true,
            photoCount: 1,
          },
          {
            id: 'srv-agua-fria',
            name: 'Ramais de água fria — Banheiro social',
            statusKey: 'attention',
            statusLabel: 'Em correção',
            percent: 50,
            isHiddenWork: true,
            photoCount: 0,
          },
        ],
      },
      {
        id: 'grp-acab',
        name: 'Acabamentos',
        percent: 0,
        services: [
          {
            id: 'srv-pintura',
            name: 'Pisos, revestimentos e pintura',
            statusKey: 'idle',
            statusLabel: 'Não iniciado',
            percent: 0,
            isHiddenWork: false,
            photoCount: 0,
          },
        ],
      },
    ],
    photos: [
      {
        id: 'ph-1',
        groupId: 'grp-supra',
        groupName: 'Supraestrutura',
        serviceName: 'Armação dos pilares do pavimento térreo',
        title: 'Armadura dos pilares P4 e P5 antes da concretagem',
        location: 'Térreo · Sala de estar · Eixo B',
        capturedAt: '27/11/2026 14:20',
        isHiddenWork: true,
        thumb: makeDemoPhotoSvg({
          title: 'Armadura Pilares P4/P5',
          subtitle: 'Térreo · Sala · Eixo B',
          bgA: '#334155',
          bgB: '#0f766e',
          motif: 'rebar',
          variantLabel: 'THUMB 320px',
          isHidden: true,
        }),
        display: makeDemoPhotoSvg({
          title: 'Armadura dos pilares P4 e P5 antes da concretagem',
          subtitle: 'Térreo · Sala de estar · Eixo B · 27/11/2026 14:20',
          bgA: '#334155',
          bgB: '#0f766e',
          motif: 'rebar',
          variantLabel: 'DISPLAY 1920px (SEM GPS)',
          isHidden: true,
        }),
      },
      {
        id: 'ph-2',
        groupId: 'grp-supra',
        groupName: 'Supraestrutura',
        serviceName: 'Armação das vigas superiores',
        title: 'Montagem das formas das vigas da varanda',
        location: 'Térreo · Varanda gourmet · Viga V8',
        capturedAt: '28/11/2026 10:05',
        isHiddenWork: true,
        thumb: makeDemoPhotoSvg({
          title: 'Armação Viga V8',
          subtitle: 'Varanda gourmet',
          bgA: '#475569',
          bgB: '#1e3a5f',
          motif: 'rebar',
          variantLabel: 'THUMB 320px',
          isHidden: true,
        }),
        display: makeDemoPhotoSvg({
          title: 'Montagem das formas e armação da viga V8',
          subtitle: 'Varanda gourmet · 28/11/2026 10:05',
          bgA: '#475569',
          bgB: '#1e3a5f',
          motif: 'rebar',
          variantLabel: 'DISPLAY 1920px (SEM GPS)',
          isHidden: true,
        }),
      },
      {
        id: 'ph-3',
        groupId: 'grp-alvenaria',
        groupName: 'Alvenaria e vedações',
        serviceName: 'Paredes externas e vergas',
        title: 'Elevação da fachada lateral com vergas de janela',
        location: 'Térreo · Fachada leste',
        capturedAt: '24/11/2026 16:40',
        isHiddenWork: false,
        thumb: makeDemoPhotoSvg({
          title: 'Alvenaria Fachada Leste',
          subtitle: 'Térreo · Vergas instaladas',
          bgA: '#7c2d12',
          bgB: '#b45309',
          motif: 'house',
          variantLabel: 'THUMB 320px',
          isHidden: false,
        }),
        display: makeDemoPhotoSvg({
          title: 'Elevação da fachada lateral com vergas de janela',
          subtitle: 'Térreo · Fachada leste · 24/11/2026 16:40',
          bgA: '#7c2d12',
          bgB: '#b45309',
          motif: 'house',
          variantLabel: 'DISPLAY 1920px (SEM GPS)',
          isHidden: false,
        }),
      },
      {
        id: 'ph-4',
        groupId: 'grp-eletrica',
        groupName: 'Instalações elétricas',
        serviceName: 'Eletrodutos e caixas embutidas',
        title: 'Passagem de eletrodutos embutidos na parede da cozinha',
        location: 'Térreo · Cozinha · Parede norte',
        capturedAt: '25/11/2026 11:15',
        isHiddenWork: true,
        thumb: makeDemoPhotoSvg({
          title: 'Eletrodutos Cozinha',
          subtitle: 'Parede norte (embutido)',
          bgA: '#1e293b',
          bgB: '#0f766e',
          motif: 'pipes',
          variantLabel: 'THUMB 320px',
          isHidden: true,
        }),
        display: makeDemoPhotoSvg({
          title: 'Passagem de eletrodutos embutidos na parede da cozinha',
          subtitle: 'Térreo · Cozinha · Parede norte · 25/11/2026 11:15',
          bgA: '#1e293b',
          bgB: '#0f766e',
          motif: 'pipes',
          variantLabel: 'DISPLAY 1920px (SEM GPS)',
          isHidden: true,
        }),
      },
      {
        id: 'ph-5',
        groupId: 'grp-hidro',
        groupName: 'Instalações hidrossanitárias',
        serviceName: 'Tubulação de esgoto sob o piso',
        title: 'Ramal de esgoto da suíte antes do aterro',
        location: 'Térreo · Suíte master · Sob contrapiso',
        capturedAt: '12/10/2026 09:30',
        isHiddenWork: true,
        thumb: makeDemoPhotoSvg({
          title: 'Esgoto Suíte Master',
          subtitle: 'Sob contrapiso',
          bgA: '#0f172a',
          bgB: '#0369a1',
          motif: 'pipes',
          variantLabel: 'THUMB 320px',
          isHidden: true,
        }),
        display: makeDemoPhotoSvg({
          title: 'Ramal de esgoto da suíte antes do aterro',
          subtitle: 'Térreo · Suíte master · 12/10/2026 09:30',
          bgA: '#0f172a',
          bgB: '#0369a1',
          motif: 'pipes',
          variantLabel: 'DISPLAY 1920px (SEM GPS)',
          isHidden: true,
        }),
      },
      {
        id: 'ph-6',
        groupId: 'grp-infra',
        groupName: 'Infraestrutura e fundações',
        serviceName: 'Impermeabilização do baldrame',
        title: 'Aplicação de impermeabilização sobre vigas baldrame',
        location: 'Fundação · Todo o perímetro',
        capturedAt: '28/09/2026 15:10',
        isHiddenWork: true,
        thumb: makeDemoPhotoSvg({
          title: 'Impermeabilização Baldrame',
          subtitle: 'Fundação · Perímetro completo',
          bgA: '#1f2937',
          bgB: '#115e59',
          motif: 'waterproof',
          variantLabel: 'THUMB 320px',
          isHidden: true,
        }),
        display: makeDemoPhotoSvg({
          title: 'Aplicação de impermeabilização sobre vigas baldrame',
          subtitle: 'Fundação · Todo o perímetro · 28/09/2026 15:10',
          bgA: '#1f2937',
          bgB: '#115e59',
          motif: 'waterproof',
          variantLabel: 'DISPLAY 1920px (SEM GPS)',
          isHidden: true,
        }),
      },
    ],
    updates: [
      {
        id: 'upd-1',
        type: 'validation',
        typeLabel: 'Etapa validada',
        badgeVariant: 'validated',
        date: '28/11/2026',
        author: 'Eng. Responsável (DEMONSTRATIVO)',
        title: 'Armação dos pilares do térreo conferida pelo engenheiro',
        body: 'Concluímos a conferência da armação dos pilares do térreo. As fotos das ferragens antes da concretagem foram arquivadas na galeria de Serviços Ocultos.',
        serviceRef: 'Supraestrutura › Armação dos pilares do pavimento térreo',
        photoIds: ['ph-1', 'ph-2'],
      },
      {
        id: 'upd-2',
        type: 'progress',
        typeLabel: 'Avanço da obra',
        badgeVariant: 'progress',
        date: '25/11/2026',
        author: 'Eng. Responsável (DEMONSTRATIVO)',
        title: 'Avanço físico publicado atualizado para 44%',
        body: 'Avançamos com as paredes externas e iniciamos a passagem dos eletrodutos embutidos na cozinha. Próxima semana daremos sequência às vigas superiores.',
        serviceRef: 'Alvenaria e vedações › Paredes externas e vergas',
        photoIds: ['ph-3', 'ph-4'],
      },
      {
        id: 'upd-3',
        type: 'issue',
        typeLabel: 'Atenção',
        badgeVariant: 'attention',
        date: '22/11/2026',
        author: 'Eng. Responsável (DEMONSTRATIVO)',
        title: 'Correção em ponto de água fria do banheiro social',
        body: 'Durante a conferência de campo, identificamos um desvio na altura do ponto do chuveiro em relação ao projeto. A equipe já está fazendo a correção antes do fechamento da parede. Avaliaremos eventual impacto no prazo e informaremos aqui.',
        serviceRef: 'Instalações hidrossanitárias › Ramais de água fria',
        photoIds: [],
      },
      {
        id: 'upd-4',
        type: 'document',
        typeLabel: 'Documento disponível',
        badgeVariant: 'done',
        date: '05/10/2026',
        author: 'Eng. Responsável (DEMONSTRATIVO)',
        title: 'ART de execução e alvará disponibilizados para consulta',
        body: 'Os documentos legais iniciais da obra estão organizados na aba Documentos para sua consulta sempre que precisar.',
        serviceRef: null,
        photoIds: [],
      },
    ],
    reports: [
      {
        id: 'rep-1',
        title: 'Relatório semanal de andamento — 22/11 a 28/11/2026',
        date: '28/11/2026',
        size: '1,4 MB · PDF',
      },
      {
        id: 'rep-2',
        title: 'Relatório mensal de outubro/2026',
        date: '01/11/2026',
        size: '2,8 MB · PDF',
      },
    ],
    documents: [
      {
        id: 'doc-1',
        category: 'Responsabilidade técnica (ART/RRT/TRT)',
        isArt: true,
        title: 'ART de Execução nº 000000 (DEMONSTRATIVO)',
        version: 'v1',
        date: '12/08/2026',
      },
      {
        id: 'doc-2',
        category: 'Licenças e alvará',
        isArt: false,
        title: 'Alvará de Construção — Prefeitura Municipal',
        version: 'v1',
        date: '05/08/2026',
      },
      {
        id: 'doc-3',
        category: 'Projetos',
        isArt: false,
        title: 'Projeto Arquitetônico Aprovado — Planta Baixa',
        version: 'v2',
        date: '18/09/2026',
      },
    ],
  },
  {
    id: 'obra-apt402-demo',
    name: 'Reforma Apt. 402 — Ed. Ipê (DEMONSTRATIVO)',
    address: 'Cambuí · Campinas/SP',
    status: 'Obra entregue',
    statusVariant: 'done',
    publishedPercent: 100,
    publishedAt: '15/06/2026',
    startDate: '02/02/2026',
    forecastDate: '15/06/2026',
    handoverDate: '15/06/2026',
    warrantyUntil: '15/06/2028', // prazo informado pela empresa (opcional); NÃO é o prazo de acesso ao histórico (>= 5 anos, §22.7)
    rtName: 'Eng. Responsável (DEMONSTRATIVO) · CREA-XX 000000',
    description:
      'Reforma interna de cozinha, área de serviço e dois banheiros. Obra concluída e entregue — histórico e fotos de serviços ocultos disponíveis para consulta, em modo somente leitura.',
    cover: makeDemoPhotoSvg({
      title: 'Reforma Apt. 402 — Entregue',
      subtitle: 'Histórico disponível para consulta',
      bgA: '#065f46',
      bgB: '#0f766e',
      motif: 'waterproof',
      variantLabel: 'CAPA',
      isHidden: false,
    }),
    lastUpdateSummary: 'Entrega realizada — registros preservados para consulta · 15/06/2026',
    wbs: [
      {
        id: 'grp-ref-imperm',
        name: 'Impermeabilização de áreas molhadas',
        percent: 100,
        services: [
          {
            id: 'srv-ref-box',
            name: 'Impermeabilização e teste de lâmina d’água — Banheiros',
            statusKey: 'validated',
            statusLabel: 'Validado pelo engenheiro',
            percent: 100,
            isHiddenWork: true,
            photoCount: 1,
          },
        ],
      },
      {
        id: 'grp-ref-acab',
        name: 'Revestimentos e entrega',
        percent: 100,
        services: [
          {
            id: 'srv-ref-piso',
            name: 'Assentamento de porcelanato e rejuntamento',
            statusKey: 'done',
            statusLabel: 'Concluído',
            percent: 100,
            isHiddenWork: false,
            photoCount: 0,
          },
        ],
      },
    ],
    photos: [
      {
        id: 'ph-ref-1',
        groupId: 'grp-ref-imperm',
        groupName: 'Impermeabilização de áreas molhadas',
        serviceName: 'Impermeabilização e teste de lâmina d’água — Banheiros',
        title: 'Teste de lâmina d’água concluído no box da suíte',
        location: 'Banheiro suíte · Área do box',
        capturedAt: '18/04/2026 11:00',
        isHiddenWork: true,
        thumb: makeDemoPhotoSvg({
          title: 'Impermeabilização Box Suíte',
          subtitle: 'Teste de lâmina d’água',
          bgA: '#0f766e',
          bgB: '#115e59',
          motif: 'waterproof',
          variantLabel: 'THUMB 320px',
          isHidden: true,
        }),
        display: makeDemoPhotoSvg({
          title: 'Teste de lâmina d’água concluído no box da suíte',
          subtitle: 'Banheiro suíte · 18/04/2026 11:00',
          bgA: '#0f766e',
          bgB: '#115e59',
          motif: 'waterproof',
          variantLabel: 'DISPLAY 1920px (SEM GPS)',
          isHidden: true,
        }),
      },
    ],
    updates: [
      {
        id: 'upd-ref-1',
        type: 'milestone',
        typeLabel: 'Obra entregue',
        badgeVariant: 'done',
        date: '15/06/2026',
        author: 'Eng. Responsável (DEMONSTRATIVO)',
        title: 'Reforma concluída e histórico disponibilizado',
        body: 'Todos os serviços previstos foram finalizados. As fotos das tubulações e da impermeabilização permanecem disponíveis aqui para consulta em futuras manutenções.',
        serviceRef: null,
        photoIds: ['ph-ref-1'],
      },
    ],
    reports: [
      {
        id: 'rep-ref-1',
        title: 'Relatório final fotográfico da reforma',
        date: '15/06/2026',
        size: '3,1 MB · PDF',
      },
    ],
    documents: [
      {
        id: 'doc-ref-1',
        category: 'Responsabilidade técnica (ART/RRT/TRT)',
        isArt: true,
        title: 'ART de Reforma nº 000000 (DEMONSTRATIVO)',
        version: 'v1',
        date: '01/02/2026',
      },
      {
        id: 'doc-ref-2',
        category: 'Projetos',
        isArt: false,
        title: 'Plano de reforma entregue ao condomínio (DEMONSTRATIVO)',
        version: 'v1',
        date: '01/02/2026',
      },
    ],
  },
]

// --- Estado da navegação do protótipo ---

const state = {
  screen: 'obras', // 'login' | 'expired' | 'shared' | 'obras' | 'empty' | 'not-found' | 'project'
  sharedState: 'valid', // 'valid' | 'expired' | 'revoked' | 'unknown' (os três últimos exibem a mesma tela neutra)
  projectId: DEMO_PROJECTS[0].id,
  tab: 'resumo', // 'resumo' | 'etapas' | 'fotos' | 'atualizacoes' | 'documentos'
  magicLinkSent: false,
  wbsFilter: 'all',
  expandedGroups: new Set(['grp-supra', 'grp-infra', 'grp-ref-imperm']),
  galleryHiddenOnly: false,
  galleryGroupId: 'all',
  timelineFilter: 'all',
  lightboxPhotos: [],
  lightboxIndex: 0,
  lastFocusedEl: null,
}

const mainEl = document.getElementById('main-content')
const backBtn = document.getElementById('header-back-btn')
const headerActions = document.getElementById('header-actions')
const bottomNav = document.getElementById('project-bottom-nav')
const announcer = document.getElementById('sr-announcer')

function announce(msg) {
  if (announcer) {
    announcer.textContent = ''
    window.setTimeout(() => {
      announcer.textContent = msg
    }, 30)
  }
}

function countServices(project) {
  const all = project.wbs.flatMap((g) => g.services)
  return { total: all.length, validated: all.filter((s) => s.statusKey === 'validated').length }
}

function getCurrentProject() {
  return DEMO_PROJECTS.find((p) => p.id === state.projectId) || DEMO_PROJECTS[0]
}

function statusIconSvg(variant) {
  switch (variant) {
    case 'validated':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>'
    case 'done':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>'
    case 'progress':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
    case 'awaiting':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 12h6M9 16h4"/></svg>'
    case 'attention':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>'
    case 'hidden':
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/></svg>'
    default:
      return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>'
  }
}

function renderBadge(label, variant) {
  return `<span class="badge badge--${variant}">${statusIconSvg(variant)}<span>${escapeXml(label)}</span></span>`
}

function renderLegalFooter() {
  return `
    <footer class="legal-footer" aria-label="Informações sobre responsabilidades">
      <h2>Sobre as informações deste portal</h2>
      <ul>
        <li><strong>O que este portal (${escapeXml(APP_NAME)}) faz:</strong> organiza e apresenta o avanço publicado, as fotos selecionadas, as atualizações e os documentos compartilhados pela empresa responsável pela obra.</li>
        <li><strong>O que continua com o profissional habilitado:</strong> execução, fiscalização presencial, critérios técnicos, conformidade com projetos e normas aplicáveis, emissão/baixa de ART/RRT/TRT no conselho e garantias contratuais ou legais da obra.</li>
        <li><strong>Separação de papéis:</strong> acompanhamento de avanço físico, validação técnica do engenheiro, ciência do cliente e aceite definitivo da obra são etapas distintas.</li>
      </ul>
    </footer>
  `
}

function renderDesktopTabs() {
  const tabs = [
    { key: 'resumo', label: 'Resumo' },
    { key: 'etapas', label: 'Etapas da obra' },
    { key: 'fotos', label: 'Galeria de fotos' },
    { key: 'atualizacoes', label: 'Linha do tempo' },
    { key: 'documentos', label: 'Documentos e relatórios' },
  ]
  return `
    <nav class="desktop-tabs" aria-label="Seções da obra">
      ${tabs
        .map(
          (t) =>
            `<button type="button" class="desktop-tab" data-tab="${t.key}" ${state.tab === t.key ? 'aria-current="page"' : ''}>${t.label}</button>`,
        )
        .join('')}
    </nav>
  `
}

// --- Telas ---

function renderLogin() {
  return `
    <section class="auth-shell card" aria-labelledby="login-title">
      <h1 id="login-title" class="page-title">Acompanhe sua obra</h1>
      <p class="page-lead">
        Entre usando o link mágico enviado para o seu e-mail ou pelo convite recebido do engenheiro responsável. Não é necessário decorar senhas.
      </p>

      <form id="magic-link-form">
        <div class="field-group">
          <label class="field-label" for="client-email">Seu e-mail cadastrado</label>
          <input
            id="client-email"
            class="field-input"
            type="email"
            required
            autocomplete="email"
            placeholder="nome@exemplo.com.br"
            value="cliente@exemplo.com.br"
          />
        </div>
        <button type="submit" class="btn-primary" style="width: 100%">
          Enviar link de acesso
        </button>
      </form>

      ${
        state.magicLinkSent
          ? `
        <div class="alert-box alert-box--info" role="status">
          <strong>Solicitação recebida.</strong> Se este e-mail estiver vinculado a uma obra, enviaremos um link de acesso de uso único válido por alguns minutos. Verifique também a caixa de spam.
          <div style="margin-top: 12px;">
            <button type="button" class="btn-primary" data-enter-portal="true">
              Simular abertura do link mágico → Entrar no portal
            </button>
          </div>
        </div>
      `
          : `
        <div class="alert-box alert-box--info">
          <strong>Primeiro acesso por convite?</strong> Abra o link recebido no e-mail do responsável pela obra.
          <div style="margin-top: 10px;">
            <button type="button" class="btn-secondary" data-enter-portal="true">
              Simular convite válido → Abrir Minhas Obras
            </button>
          </div>
        </div>
      `
      }
    </section>
  `
}

function renderExpiredLink() {
  return `
    <section class="auth-shell card" aria-labelledby="expired-title">
      <div style="margin-bottom: 10px;">${renderBadge('Link indisponível', 'attention')}</div>
      <h1 id="expired-title" class="page-title">Este link de acesso não está mais disponível</h1>
      <p class="page-lead">
        Por segurança, links de convite e acesso são de uso único e têm prazo de validade. Ele pode ter expirado, já ter sido utilizado ou ter sido revogado pelo responsável pela obra.
      </p>
      <div style="display: flex; flex-wrap: wrap; gap: 10px;">
        <button type="button" class="btn-primary" data-jump="login">Solicitar novo link de acesso</button>
      </div>
    </section>
  `
}

function renderSharedLink() {
  if (state.sharedState !== 'valid') {
    // Mesma tela e mesmo texto para expirado, revogado e inexistente: nada de dados da obra nem do motivo.
    return `
    <section class="auth-shell card" aria-labelledby="shared-off-title">
      <div style="margin-bottom: 10px;">${renderBadge('Link indisponível', 'attention')}</div>
      <h1 id="shared-off-title" class="page-title">Este link não está disponível</h1>
      <p class="page-lead">
        Ele pode ter expirado, ter sido desativado ou não existir. Se você precisa acessar este conteúdo, peça um novo link ao responsável pela obra.
      </p>
      <p class="muted-note">
        Nota de design (§22.8): link expirado, revogado ou inexistente exibem exatamente esta tela, sem revelar a obra, a empresa nem o motivo.
      </p>
    </section>
  `
  }
  const project = DEMO_PROJECTS[0]
  const report = project.reports[0]
  return `
    <section aria-labelledby="shared-title">
      <div class="alert-box alert-box--info" role="note" style="margin-top: 0;">
        <strong>Link compartilhado, somente leitura.</strong> Válido até <span class="tabular">08/12/2026</span>. O responsável pela obra pode desativá-lo a qualquer momento.
      </div>
      <article class="card">
        <div class="project-card__top">
          ${renderBadge('Relatório compartilhado', 'done')}
          <span class="meta-text tabular">Emitido em ${report.date}</span>
        </div>
        <h1 id="shared-title" class="page-title" style="margin-top: 10px;">${escapeXml(report.title)}</h1>
        <p class="meta-text">${escapeXml(project.name)}</p>
        <div class="progress-row" style="margin-top: 12px;">
          <span class="meta-text">Avanço físico publicado</span>
          <strong class="tabular" style="color: var(--brand-ink)">${project.publishedPercent}%</strong>
        </div>
        <div class="progress-track" role="progressbar" aria-label="Avanço físico publicado" aria-valuenow="${project.publishedPercent}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill" style="width: ${project.publishedPercent}%"></div>
        </div>
        <p class="meta-text" style="margin-top: 8px;">Percentual publicado pelo engenheiro em ${project.publishedAt}.</p>
        <div style="margin-top: 14px;">
          <button type="button" class="btn-primary" data-demo-download="${escapeXml(report.title)}">Abrir PDF (demo)</button>
        </div>
        <p class="muted-note" style="margin-top: 12px;">
          Esta página não mostra endereço, dados do cliente nem fotos com localização. Para ver a obra completa, entre com o seu acesso pessoal.
        </p>
      </article>
      ${renderLegalFooter()}
    </section>
  `
}

function renderProjectsList() {
  return `
    <section aria-labelledby="obras-title">
      <h1 id="obras-title" class="page-title">Olá, Cliente Exemplo</h1>
      <p class="page-lead">Acompanhe o andamento publicado, fotos e documentos das suas obras vinculadas.</p>

      <div class="projects-grid">
        ${DEMO_PROJECTS.map(
          (p) => `
          <article class="card project-card">
            <img class="project-card__cover" src="${p.cover}" alt="Foto de capa demonstrativa da obra ${escapeXml(p.name)}" loading="eager" />
            <div class="project-card__body">
              <div class="project-card__top">
                ${renderBadge(p.status, p.statusVariant)}
                <span class="meta-text tabular">Atualizado em ${p.publishedAt}</span>
              </div>
              <div>
                <h2 class="project-card__name">${escapeXml(p.name)}</h2>
                <p class="meta-text">${escapeXml(p.address)}</p>
              </div>
              <div>
                <div class="progress-row">
                  <span class="meta-text">Avanço físico publicado</span>
                  <strong class="tabular" style="color: var(--brand-ink)">${p.publishedPercent}%</strong>
                </div>
                <div
                  class="progress-track"
                  role="progressbar"
                  aria-label="Avanço físico publicado de ${escapeXml(p.name)}"
                  aria-valuenow="${p.publishedPercent}"
                  aria-valuemin="0"
                  aria-valuemax="100"
                >
                  <div class="progress-fill" style="width: ${p.publishedPercent}%"></div>
                </div>
              </div>
              <p class="meta-text tabular">
                ${
                  p.handoverDate
                    ? `Obra entregue em ${p.handoverDate} — histórico disponível para consulta`
                    : `Previsão de entrega: ${p.forecastDate}`
                }
              </p>
              ${p.warrantyUntil ? `<p class="meta-text tabular">Prazo de garantia informado pela empresa: ${p.warrantyUntil}</p>` : ''}
              <p class="meta-text"><strong>Última atualização:</strong> ${escapeXml(p.lastUpdateSummary)}</p>
              <button type="button" class="btn-primary" data-open-project="${p.id}">
                Acompanhar obra
              </button>
            </div>
          </article>
        `,
        ).join('')}
      </div>

      ${renderLegalFooter()}
    </section>
  `
}

function renderEmptyProjects() {
  return `
    <section class="auth-shell card" aria-labelledby="empty-title">
      <h1 id="empty-title" class="page-title">Nenhuma obra disponível</h1>
      <p class="page-lead">
        Ainda não há obras vinculadas à sua conta ou o acesso foi encerrado pelo responsável técnico. Caso acredite que isso seja um engano, entre em contato com a empresa responsável pela sua obra.
      </p>
      <button type="button" class="btn-secondary" data-jump="obras">Voltar para demonstração com obras</button>
    </section>
  `
}

function renderNotFound() {
  return `
    <section class="auth-shell card" aria-labelledby="not-found-title">
      <div style="margin-bottom: 10px;">${renderBadge('Não encontrado', 'idle')}</div>
      <h1 id="not-found-title" class="page-title">Obra não encontrada</h1>
      <p class="page-lead">
        A obra solicitada pode ter sido removida ou não estar vinculada à sua conta.
      </p>
      <p class="muted-note">
        Nota de design (US-19): quando o Cliente A1 tenta abrir a URL direta da obra A2, o portal exibe exatamente esta tela neutra — nunca informa "Acesso negado" nem confirma que o identificador existe.
      </p>
      <div style="margin-top: 16px;">
        <button type="button" class="btn-primary" data-jump="obras">Voltar para minhas obras</button>
      </div>
    </section>
  `
}

function renderProjectResumo(project) {
  const recentPhotos = project.photos.slice(0, 4)
  const latestUpdate = project.updates[0]
  return `
    <article class="card hero-card">
      <img class="hero-card__img" src="${project.cover}" alt="Foto principal demonstrativa da obra ${escapeXml(project.name)}" fetchpriority="high" />
      <div class="hero-card__content">
        <div class="project-card__top">
          ${renderBadge(project.status, project.statusVariant)}
          <span class="meta-text tabular">Publicado em ${project.publishedAt}</span>
        </div>
        <h1 class="page-title">${escapeXml(project.name)}</h1>
        <p class="meta-text">${escapeXml(project.address)} · ${escapeXml(project.rtName)}</p>
        <p style="margin: 0;">${escapeXml(project.description)}</p>
        ${
          project.handoverDate
            ? `<div class="alert-box alert-box--info" style="margin: 4px 0 0;">
                 <strong>Obra entregue em ${project.handoverDate} — histórico disponível para consulta.</strong> Acesso somente leitura ao histórico, documentos e galeria de serviços ocultos.
                 ${project.warrantyUntil ? `<br />Prazo de garantia informado pela empresa: <span class="tabular">${project.warrantyUntil}</span>.` : ''}
               </div>`
            : ''
        }
      </div>
    </article>

    <div class="kpi-grid">
      <section class="kpi-card" aria-labelledby="kpi-progress-title">
        <h2 id="kpi-progress-title" class="kpi-label">Avanço físico publicado</h2>
        <div class="progress-row">
          <span class="progress-big tabular">${project.publishedPercent}%</span>
          <span class="meta-text tabular">Publicado em ${project.publishedAt}</span>
        </div>
        <div
          class="progress-track"
          role="progressbar"
          aria-label="Avanço físico publicado da obra"
          aria-valuenow="${project.publishedPercent}"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <div class="progress-fill" style="width: ${project.publishedPercent}%"></div>
        </div>
        <p class="muted-note" style="margin-top: 8px;">
          Percentual publicado pelo engenheiro em ${project.publishedAt} (não é cálculo provisório de campo).
        </p>
      </section>

      <section class="kpi-card" aria-labelledby="kpi-validated-title">
        <h2 id="kpi-validated-title" class="kpi-label">Serviços conferidos pelo engenheiro</h2>
        <div style="display: flex; align-items: baseline; gap: 8px; margin-bottom: 10px;">
          <strong class="tabular" style="font-size: 1.5rem; color: var(--st-validated-fg);">
            ${countServices(project).validated} de ${countServices(project).total}
          </strong>
          <span class="meta-text">serviços validados pelo engenheiro</span>
        </div>
        <div class="dates-grid">
          <div class="date-pill">
            <span class="date-pill__label">Início</span>
            <span class="date-pill__value tabular">${project.startDate}</span>
          </div>
          <div class="date-pill">
            <span class="date-pill__label">${project.handoverDate ? 'Entrega realizada' : 'Previsão de entrega'}</span>
            <span class="date-pill__value tabular">${project.handoverDate || project.forecastDate}</span>
          </div>
          ${
            project.warrantyUntil
              ? `<div class="date-pill">
            <span class="date-pill__label">Prazo de garantia informado pela empresa</span>
            <span class="date-pill__value tabular">${project.warrantyUntil}</span>
          </div>`
              : ''
          }
        </div>
      </section>
    </div>

    <div class="section-header">
      <h2 class="section-title">Resumo das etapas</h2>
      <button type="button" class="link-action" data-tab="etapas">Ver todas as etapas →</button>
    </div>
    <div class="card">
      ${project.wbs
        .slice(0, 4)
        .map(
          (g) => `
        <div style="padding: 8px 0;">
          <div class="progress-row">
            <strong>${escapeXml(g.name)}</strong>
            <span class="tabular" style="font-weight: 700; color: var(--brand-ink);">${g.percent}%</span>
          </div>
          <div class="progress-track" aria-hidden="true">
            <div class="progress-fill" style="width: ${g.percent}%"></div>
          </div>
        </div>
      `,
        )
        .join('')}
    </div>

    ${
      latestUpdate
        ? `
      <div class="section-header">
        <h2 class="section-title">Última atualização publicada</h2>
        <button type="button" class="link-action" data-tab="atualizacoes">Ver linha do tempo →</button>
      </div>
      <article class="card">
        <div class="timeline-card__head">
          ${renderBadge(latestUpdate.typeLabel, latestUpdate.badgeVariant)}
          <span class="meta-text tabular">${latestUpdate.date} · ${escapeXml(latestUpdate.author)}</span>
        </div>
        <h3 class="timeline-card__title">${escapeXml(latestUpdate.title)}</h3>
        <p style="margin: 0;">${escapeXml(latestUpdate.body)}</p>
      </article>
    `
        : ''
    }

    <div class="section-header">
      <h2 class="section-title">Fotos recentes</h2>
      <button type="button" class="link-action" data-tab="fotos">Abrir galeria (${project.photos.length}) →</button>
    </div>
    <div class="photo-grid">
      ${recentPhotos
        .map(
          (ph) => `
        <button type="button" class="photo-tile" data-open-photo="${ph.id}">
          <img class="photo-tile__thumb" src="${ph.thumb}" alt="${escapeXml(ph.title)} — ${escapeXml(ph.location)}" loading="lazy" />
          <div class="photo-tile__caption">
            <span class="photo-tile__title">${escapeXml(ph.title)}</span>
            <span class="meta-text tabular">${ph.capturedAt}</span>
            ${ph.isHiddenWork ? renderBadge('Serviço oculto', 'hidden') : ''}
          </div>
        </button>
      `,
        )
        .join('')}
    </div>

    ${renderLegalFooter()}
  `
}

function renderProjectEtapas(project) {
  const filters = [
    { key: 'all', label: 'Todas' },
    { key: 'progress', label: 'Em execução' },
    { key: 'done', label: 'Concluídas' },
    { key: 'validated', label: 'Validadas' },
    { key: 'hidden', label: 'Serviços ocultos' },
  ]

  const matchService = (s) => {
    if (state.wbsFilter === 'all') return true
    if (state.wbsFilter === 'progress') return s.statusKey === 'progress' || s.statusKey === 'awaiting' || s.statusKey === 'attention'
    if (state.wbsFilter === 'done') return s.statusKey === 'done' || s.statusKey === 'validated'
    if (state.wbsFilter === 'validated') return s.statusKey === 'validated'
    if (state.wbsFilter === 'hidden') return s.isHiddenWork
    return true
  }

  const filteredGroups = project.wbs
    .map((g) => ({ ...g, services: g.services.filter(matchService) }))
    .filter((g) => g.services.length > 0)

  return `
    <section aria-labelledby="etapas-title">
      <h1 id="etapas-title" class="page-title">Etapas da obra</h1>
      <p class="page-lead">
        Acompanhe o avanço publicado por etapa (atualizado em ${project.publishedAt}). Somente itens liberados ao cliente são exibidos.
      </p>

      <div class="chips-row" role="group" aria-label="Filtrar etapas por situação">
        ${filters
          .map(
            (f) => `
          <button
            type="button"
            class="chip-btn ${f.key === 'hidden' ? 'chip-btn--hidden-work' : ''}"
            data-wbs-filter="${f.key}"
            aria-pressed="${state.wbsFilter === f.key ? 'true' : 'false'}"
          >
            ${f.label}
          </button>
        `,
          )
          .join('')}
      </div>

      ${
        filteredGroups.length === 0
          ? `<div class="card"><p class="meta-text">Nenhum serviço encontrado para o filtro selecionado.</p></div>`
          : filteredGroups
              .map((g) => {
                const isOpen = state.expandedGroups.has(g.id) || state.wbsFilter !== 'all'
                const completedCount = g.services.filter(
                  (s) => s.statusKey === 'done' || s.statusKey === 'validated',
                ).length
                return `
            <article class="wbs-group">
              <button
                type="button"
                class="wbs-group__trigger"
                data-toggle-group="${g.id}"
                aria-expanded="${isOpen ? 'true' : 'false'}"
                aria-controls="panel-${g.id}"
              >
                <div class="wbs-group__head">
                  <span class="wbs-group__title">${isOpen ? '▾' : '▸'} ${escapeXml(g.name)}</span>
                  <span class="wbs-group__pct tabular">${g.percent}%</span>
                </div>
                <div class="progress-track" aria-hidden="true">
                  <div class="progress-fill" style="width: ${g.percent}%"></div>
                </div>
                <span class="meta-text tabular">${completedCount} de ${g.services.length} itens concluídos ou validados</span>
              </button>
              <ul class="wbs-services" id="panel-${g.id}" ${isOpen ? '' : 'hidden'}>
                ${g.services
                  .map(
                    (s) => `
                  <li class="wbs-service">
                    <div class="wbs-service__top">
                      <span class="wbs-service__name">${escapeXml(s.name)}</span>
                      ${renderBadge(s.statusLabel, s.statusKey)}
                    </div>
                    <div class="wbs-service__meta">
                      ${s.statusKey === 'progress' ? `<span class="meta-text tabular">Avanço: <strong>${s.percent}%</strong></span>` : ''}
                      ${
                        s.isHiddenWork
                          ? `${renderBadge('Serviço oculto', 'hidden')}
                             <button type="button" class="help-link-btn" data-open-hidden-help="true">O que é isso?</button>`
                          : ''
                      }
                      ${
                        s.photoCount > 0
                          ? `<button type="button" class="link-action" style="min-height: 36px; padding: 2px 6px;" data-open-group-photos="${g.id}">
                               Ver fotos (${s.photoCount})
                             </button>`
                          : ''
                      }
                    </div>
                  </li>
                `,
                  )
                  .join('')}
              </ul>
            </article>
          `
              })
              .join('')
      }
    </section>
  `
}

function renderProjectFotos(project) {
  const hiddenCount = project.photos.filter((p) => p.isHiddenWork).length
  const filteredPhotos = project.photos.filter((p) => {
    if (state.galleryHiddenOnly && !p.isHiddenWork) return false
    if (state.galleryGroupId !== 'all' && p.groupId !== state.galleryGroupId) return false
    return true
  })

  return `
    <section aria-labelledby="fotos-title">
      <h1 id="fotos-title" class="page-title">Galeria de fotos</h1>
      <p class="page-lead">
        A grade usa miniaturas leves para carregar rápido no celular. Toque em qualquer foto para ampliar (sem dados de GPS).
      </p>

      <div class="chips-row">
        <button
          type="button"
          class="chip-btn chip-btn--hidden-work"
          id="toggle-hidden-photos"
          aria-pressed="${state.galleryHiddenOnly ? 'true' : 'false'}"
        >
          ${statusIconSvg('hidden')}
          <span>Serviços ocultos (${hiddenCount})</span>
        </button>

        <label class="sr-only" for="gallery-group-select">Filtrar por etapa</label>
        <select id="gallery-group-select" class="filter-select" aria-label="Filtrar fotos por etapa">
          <option value="all" ${state.galleryGroupId === 'all' ? 'selected' : ''}>Todas as etapas</option>
          ${project.wbs
            .map(
              (g) =>
                `<option value="${g.id}" ${state.galleryGroupId === g.id ? 'selected' : ''}>${escapeXml(g.name)}</option>`,
            )
            .join('')}
        </select>

        <button type="button" class="help-link-btn" data-open-hidden-help="true">
          Entenda os serviços ocultos
        </button>
      </div>

      ${
        state.galleryHiddenOnly
          ? `
        <div class="alert-box alert-box--hidden" role="status">
          <strong>Serviços ocultos:</strong> registros fotográficos de etapas que ficam dentro das paredes, pisos ou estrutura (ferragens, tubulações e impermeabilização), preservados para futuras manutenções.
        </div>
      `
          : ''
      }

      ${
        filteredPhotos.length === 0
          ? `<div class="card"><p class="meta-text">Nenhuma foto encontrada com os filtros selecionados.</p></div>`
          : `
        <div class="photo-grid">
          ${filteredPhotos
            .map(
              (ph) => `
            <button type="button" class="photo-tile" data-open-photo="${ph.id}">
              <img class="photo-tile__thumb" src="${ph.thumb}" alt="${escapeXml(ph.title)} — ${escapeXml(ph.location)}" loading="lazy" />
              <div class="photo-tile__caption">
                <span class="photo-tile__title">${escapeXml(ph.title)}</span>
                <span class="meta-text">${escapeXml(ph.location)}</span>
                <span class="meta-text tabular">${ph.capturedAt}</span>
                ${ph.isHiddenWork ? renderBadge('Serviço oculto', 'hidden') : ''}
              </div>
            </button>
          `,
            )
            .join('')}
        </div>
      `
      }
    </section>
  `
}

function renderProjectAtualizacoes(project) {
  const filters = [
    { key: 'all', label: 'Todas' },
    { key: 'validation', label: 'Conferências' },
    { key: 'progress', label: 'Avanço' },
    { key: 'issue', label: 'Atenção' },
    { key: 'document', label: 'Documentos' },
  ]
  const items = project.updates.filter(
    (u) => state.timelineFilter === 'all' || u.type === state.timelineFilter,
  )

  return `
    <section aria-labelledby="timeline-title">
      <h1 id="timeline-title" class="page-title">Linha do tempo</h1>
      <p class="page-lead">Atualizações publicadas pelo responsável técnico da obra em ordem cronológica.</p>

      <div class="chips-row" role="group" aria-label="Filtrar linha do tempo">
        ${filters
          .map(
            (f) => `
          <button
            type="button"
            class="chip-btn"
            data-timeline-filter="${f.key}"
            aria-pressed="${state.timelineFilter === f.key ? 'true' : 'false'}"
          >
            ${f.label}
          </button>
        `,
          )
          .join('')}
      </div>

      ${
        items.length === 0
          ? `<div class="card"><p class="meta-text">Nenhuma atualização publicada nesta categoria.</p></div>`
          : items
              .map((u) => {
                const linkedPhotos = u.photoIds
                  .map((id) => project.photos.find((p) => p.id === id))
                  .filter(Boolean)
                return `
            <article class="card">
              <div class="timeline-card__head">
                ${renderBadge(u.typeLabel, u.badgeVariant)}
                <span class="meta-text tabular">${u.date} · Publicado por ${escapeXml(u.author)}</span>
              </div>
              <h2 class="timeline-card__title">${escapeXml(u.title)}</h2>
              <p style="margin: 0 0 8px;">${escapeXml(u.body)}</p>
              ${u.serviceRef ? `<p class="meta-text"><strong>Etapa relacionada:</strong> ${escapeXml(u.serviceRef)}</p>` : ''}
              ${
                linkedPhotos.length > 0
                  ? `
                <div class="timeline-thumbs">
                  ${linkedPhotos
                    .map(
                      (ph) => `
                    <button type="button" class="timeline-thumb-btn" data-open-photo="${ph.id}" aria-label="Ampliar foto: ${escapeXml(ph.title)}">
                      <img src="${ph.thumb}" alt="${escapeXml(ph.title)}" loading="lazy" />
                    </button>
                  `,
                    )
                    .join('')}
                </div>
              `
                  : ''
              }
              <div class="future-ack-slot">
                <em>Área reservada (Fatia 0.1b / Brief C-03):</em> confirmação de leitura (ciência) — assinatura eletrônica simples; ciência indica leitura e não é aprovação técnica nem aceite da obra.
              </div>
            </article>
          `
              })
              .join('')
      }
    </section>
  `
}

function renderProjectDocumentos(project) {
  return `
    <section aria-labelledby="docs-title">
      <h1 id="docs-title" class="page-title">Documentos e relatórios</h1>
      <p class="page-lead">Somente documentos e relatórios autorizados pelo responsável técnico ficam disponíveis aqui.</p>

      <div class="card">
        <h2 class="section-title" style="margin-bottom: 8px;">Relatórios de andamento</h2>
        ${
          project.reports.length === 0
            ? '<p class="meta-text">Nenhum relatório publicado até o momento.</p>'
            : project.reports
                .map(
                  (r) => `
            <div class="doc-item">
              <div class="doc-item__info">
                <strong>${escapeXml(r.title)}</strong>
                <span class="meta-text tabular">Emitido em ${r.date} · ${r.size}</span>
              </div>
              <button type="button" class="btn-secondary" data-demo-download="${escapeXml(r.title)}">
                Abrir PDF (demo)
              </button>
            </div>
          `,
                )
                .join('')
        }
      </div>

      <div class="card">
        <h2 class="section-title" style="margin-bottom: 8px;">Documentos da obra</h2>
        <div class="alert-box alert-box--info" style="margin-top: 4px;">
          <strong>Sobre ART / RRT / TRT:</strong> o sistema apenas organiza a cópia do documento para sua consulta. A emissão e a baixa oficiais são realizadas pelo profissional no conselho de classe (CREA, CAU ou CFT).
        </div>
        ${
          project.documents.length === 0
            ? '<p class="meta-text">Nenhum documento disponibilizado nesta obra até o momento.</p>'
            : project.documents
                .map(
                  (d) => `
            <div class="doc-item">
              <div class="doc-item__info">
                <span class="meta-text">${escapeXml(d.category)} · Versão ${escapeXml(d.version)}</span>
                <strong>${escapeXml(d.title)}</strong>
                <span class="meta-text tabular">Disponibilizado em ${d.date}</span>
              </div>
              <button type="button" class="btn-secondary" data-demo-download="${escapeXml(d.title)}">
                Visualizar (demo)
              </button>
            </div>
          `,
                )
                .join('')
        }
      </div>

      ${renderLegalFooter()}
    </section>
  `
}

// --- Renderização principal ---

function render() {
  const isProject = state.screen === 'project'
  const isAuthed = state.screen === 'obras' || state.screen === 'empty' || state.screen === 'not-found' || isProject

  backBtn.hidden = !isProject
  headerActions.hidden = !isAuthed
  bottomNav.hidden = !isProject

  if (isProject) {
    bottomNav.querySelectorAll('[data-tab]').forEach((btn) => {
      if (btn.dataset.tab === state.tab) {
        btn.setAttribute('aria-current', 'page')
      } else {
        btn.removeAttribute('aria-current')
      }
    })
  }

  let html = ''
  if (state.screen === 'login') {
    html = renderLogin()
  } else if (state.screen === 'expired') {
    html = renderExpiredLink()
  } else if (state.screen === 'shared') {
    html = renderSharedLink()
  } else if (state.screen === 'obras') {
    html = renderProjectsList()
  } else if (state.screen === 'empty') {
    html = renderEmptyProjects()
  } else if (state.screen === 'not-found') {
    html = renderNotFound()
  } else if (isProject) {
    const project = getCurrentProject()
    html = renderDesktopTabs()
    if (state.tab === 'resumo') html += renderProjectResumo(project)
    if (state.tab === 'etapas') html += renderProjectEtapas(project)
    if (state.tab === 'fotos') html += renderProjectFotos(project)
    if (state.tab === 'atualizacoes') html += renderProjectAtualizacoes(project)
    if (state.tab === 'documentos') html += renderProjectDocumentos(project)
  }

  mainEl.innerHTML = html
  bindDynamicEvents()
}

// --- Lightbox acessível ---

const lightboxEl = document.getElementById('lightbox')
const lightboxImg = document.getElementById('lightbox-img')
const lightboxTitle = document.getElementById('lightbox-title')
const lightboxMeta = document.getElementById('lightbox-meta')
const lightboxBadges = document.getElementById('lightbox-badges')
const lightboxDownload = document.getElementById('lightbox-download')
const lightboxClose = document.getElementById('lightbox-close')
const lightboxPrev = document.getElementById('lightbox-prev')
const lightboxNext = document.getElementById('lightbox-next')

function updateLightboxView() {
  const ph = state.lightboxPhotos[state.lightboxIndex]
  if (!ph) return
  lightboxTitle.textContent = ph.title
  lightboxMeta.textContent = `${ph.groupName} › ${ph.serviceName} · ${ph.location} · ${ph.capturedAt}`
  lightboxImg.src = ph.display
  lightboxImg.alt = `${ph.title} — ${ph.location}`
  lightboxDownload.href = ph.display
  lightboxDownload.download = `${ph.id}-display-sem-gps.svg`
  lightboxBadges.innerHTML = ph.isHiddenWork
    ? `${renderBadge('Serviço oculto', 'hidden')} ${renderBadge('Sem dados de GPS', 'idle')}`
    : renderBadge('Sem dados de GPS', 'idle')
  lightboxPrev.hidden = state.lightboxPhotos.length <= 1
  lightboxNext.hidden = state.lightboxPhotos.length <= 1
}

// --- Foco preso e fundo inerte nos diálogos ---

const BACKGROUND_SELECTORS = ['.skip-link', '.demo-toolbar', '#portal-header', '#main-content', '#project-bottom-nav']
let activeModal = null

function setBackgroundInert(on) {
  BACKGROUND_SELECTORS.forEach((sel) => {
    const el = document.querySelector(sel)
    if (!el) return
    if (on) el.setAttribute('inert', '')
    else el.removeAttribute('inert')
  })
}

function getFocusable(container) {
  return Array.from(
    container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
  ).filter((el) => el.getClientRects().length > 0)
}

function openModal(modalEl, initialFocusEl) {
  state.lastFocusedEl = document.activeElement
  activeModal = modalEl
  setBackgroundInert(true)
  modalEl.hidden = false
  initialFocusEl.focus()
}

function closeModal(modalEl) {
  modalEl.hidden = true
  if (activeModal === modalEl) activeModal = null
  setBackgroundInert(false)
  const back = state.lastFocusedEl
  if (back && document.contains(back) && typeof back.focus === 'function') back.focus()
  else mainEl.focus()
}

function openLightbox(photoId) {
  const project = getCurrentProject()
  const idx = project.photos.findIndex((p) => p.id === photoId)
  if (idx < 0) return
  state.lightboxPhotos = project.photos
  state.lightboxIndex = idx
  updateLightboxView()
  openModal(lightboxEl, lightboxClose)
}

function closeLightbox() {
  closeModal(lightboxEl)
}

// --- Modal de ajuda Serviço Oculto ---

const hiddenModalEl = document.getElementById('hidden-work-modal')
const hiddenCloseBtn = document.getElementById('hidden-work-close')
const hiddenOkBtn = document.getElementById('hidden-work-ok')

function openHiddenHelp() {
  openModal(hiddenModalEl, hiddenCloseBtn)
}

function closeHiddenHelp() {
  closeModal(hiddenModalEl)
}

// --- Eventos dinâmicos ---

function bindDynamicEvents() {
  const magicForm = document.getElementById('magic-link-form')
  if (magicForm) {
    magicForm.addEventListener('submit', (e) => {
      e.preventDefault()
      state.magicLinkSent = true
      render()
      announce('Solicitação de link de acesso enviada.')
    })
  }

  mainEl.querySelectorAll('[data-enter-portal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.screen = 'obras'
      state.magicLinkSent = false
      render()
      mainEl.focus()
    })
  })

  mainEl.querySelectorAll('[data-open-project]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.projectId = btn.dataset.openProject
      state.screen = 'project'
      state.tab = 'resumo'
      state.galleryHiddenOnly = false
      state.galleryGroupId = 'all'
      state.wbsFilter = 'all'
      state.timelineFilter = 'all'
      render()
      window.scrollTo({ top: 0 })
      mainEl.focus()
    })
  })

  mainEl.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.tab
      render()
      window.scrollTo({ top: 0 })
    })
  })

  mainEl.querySelectorAll('[data-wbs-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.wbsFilter = btn.dataset.wbsFilter
      render()
    })
  })

  mainEl.querySelectorAll('[data-toggle-group]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleGroup
      if (state.expandedGroups.has(id)) {
        state.expandedGroups.delete(id)
      } else {
        state.expandedGroups.add(id)
      }
      render()
    })
  })

  mainEl.querySelectorAll('[data-open-group-photos]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tab = 'fotos'
      state.galleryGroupId = btn.dataset.openGroupPhotos
      state.galleryHiddenOnly = false
      render()
      window.scrollTo({ top: 0 })
    })
  })

  const toggleHiddenBtn = document.getElementById('toggle-hidden-photos')
  if (toggleHiddenBtn) {
    toggleHiddenBtn.addEventListener('click', () => {
      state.galleryHiddenOnly = !state.galleryHiddenOnly
      render()
      announce(
        state.galleryHiddenOnly
          ? 'Filtro Serviços ocultos ativado.'
          : 'Filtro Serviços ocultos desativado.',
      )
    })
  }

  const groupSelect = document.getElementById('gallery-group-select')
  if (groupSelect) {
    groupSelect.addEventListener('change', (e) => {
      state.galleryGroupId = e.target.value
      render()
    })
  }

  mainEl.querySelectorAll('[data-timeline-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.timelineFilter = btn.dataset.timelineFilter
      render()
    })
  })

  mainEl.querySelectorAll('[data-open-photo]').forEach((btn) => {
    btn.addEventListener('click', () => openLightbox(btn.dataset.openPhoto))
  })

  mainEl.querySelectorAll('[data-open-hidden-help]').forEach((btn) => {
    btn.addEventListener('click', () => openHiddenHelp())
  })

  mainEl.querySelectorAll('[data-demo-download]').forEach((btn) => {
    btn.addEventListener('click', () => {
      announce(
        `Ação demonstrativa: na Fase B, "${btn.dataset.demoDownload}" abrirá por URL assinada de curta duração.`,
      )
      window.alert(
        `DEMONSTRATIVO (Fase A): na implementação (Fase B), "${btn.dataset.demoDownload}" será aberto via URL assinada curta (5 min) após verificação RLS.`,
      )
    })
  })

  mainEl.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.screen = btn.dataset.jump
      render()
    })
  })
}

// --- Eventos globais estáticos ---

document.querySelectorAll('[data-theme-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = THEME_PRESETS[btn.dataset.themePreset]
    if (preset) {
      applyBrandTheme(preset.color, preset.orgName, preset.initials, preset.key)
    }
  })
})

document.getElementById('custom-brand-color').addEventListener('input', (e) => {
  applyBrandTheme(e.target.value, 'Empresa Personalizada (DEMONSTRATIVO)', 'EP', null)
})

document.querySelectorAll('.demo-toolbar [data-jump]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.screen = btn.dataset.jump
    if (btn.dataset.shared) state.sharedState = btn.dataset.shared
    state.magicLinkSent = false
    render()
    mainEl.focus()
  })
})

backBtn.addEventListener('click', () => {
  state.screen = 'obras'
  render()
  mainEl.focus()
})

document.getElementById('logout-btn').addEventListener('click', () => {
  state.screen = 'login'
  state.magicLinkSent = false
  render()
  mainEl.focus()
})

bottomNav.querySelectorAll('[data-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab
    render()
    window.scrollTo({ top: 0 })
  })
})

lightboxClose.addEventListener('click', closeLightbox)
lightboxEl.addEventListener('click', (e) => {
  if (e.target === lightboxEl) closeLightbox()
})
lightboxPrev.addEventListener('click', () => {
  state.lightboxIndex =
    (state.lightboxIndex - 1 + state.lightboxPhotos.length) % state.lightboxPhotos.length
  updateLightboxView()
})
lightboxNext.addEventListener('click', () => {
  state.lightboxIndex = (state.lightboxIndex + 1) % state.lightboxPhotos.length
  updateLightboxView()
})

hiddenCloseBtn.addEventListener('click', closeHiddenHelp)
hiddenOkBtn.addEventListener('click', closeHiddenHelp)
hiddenModalEl.addEventListener('click', (e) => {
  if (e.target === hiddenModalEl) closeHiddenHelp()
})

document.addEventListener('keydown', (e) => {
  if (!activeModal) return
  if (e.key === 'Escape') {
    e.preventDefault()
    closeModal(activeModal)
    return
  }
  if (activeModal === lightboxEl) {
    if (e.key === 'ArrowLeft') lightboxPrev.click()
    if (e.key === 'ArrowRight') lightboxNext.click()
  }
  if (e.key === 'Tab') {
    const items = getFocusable(activeModal)
    if (items.length === 0) {
      e.preventDefault()
      return
    }
    const first = items[0]
    const last = items[items.length - 1]
    const current = document.activeElement
    if (!activeModal.contains(current)) {
      e.preventDefault()
      first.focus()
    } else if (e.shiftKey && current === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && current === last) {
      e.preventDefault()
      first.focus()
    }
  }
})

// Inicialização
applyBrandTheme(
  THEME_PRESETS.dark.color,
  THEME_PRESETS.dark.orgName,
  THEME_PRESETS.dark.initials,
  'dark',
)
render()
