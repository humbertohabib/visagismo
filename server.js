const fs = require("fs");
const path = require("path");
const express = require("express");
const multer = require("multer");
const PDFDocument = require("pdfkit");
const nodemailer = require("nodemailer");
const sharp = require("sharp");
const { v4: uuidv4 } = require("uuid");
require("dotenv").config();

const app = express();
const port = Number(process.env.PORT || 3000);
const baseUrl = process.env.BASE_URL || `http://localhost:${port}`;

const rootDir = __dirname;
const uploadsDir = path.join(rootDir, "uploads");
const generatedDir = path.join(rootDir, "generated");

fs.mkdirSync(uploadsDir, { recursive: true });
fs.mkdirSync(generatedDir, { recursive: true });

const allowedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const jobs = new Map();

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, "_");
    cb(null, `${Date.now()}-${safeName}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (allowedMimeTypes.has(file.mimetype)) {
      cb(null, true);
      return;
    }

    cb(new Error("Formato de imagem inválido. Use JPG, PNG ou WEBP."));
  }
});

app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
app.use("/assets", express.static(path.join(rootDir, "public")));
app.use("/generated", express.static(generatedDir));
app.use("/uploads", express.static(uploadsDir));

app.get("/", (_req, res) => {
  res.sendFile(path.join(rootDir, "public", "index.html"));
});

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "visagismo-ia-mvp",
    timestamp: new Date().toISOString()
  });
});

app.get("/api/jobs/:id", (req, res) => {
  const job = jobs.get(req.params.id);

  if (!job) {
    res.status(404).json({ error: "Projeto não encontrado." });
    return;
  }

  res.json(job);
});

app.post(
  "/api/visagismo",
  upload.fields([
    { name: "fotoFrontal", maxCount: 1 },
    { name: "fotoPerfil", maxCount: 1 }
  ]),
  async (req, res) => {
    try {
      const files = req.files || {};
      const frontal = files.fotoFrontal?.[0];
      const perfil = files.fotoPerfil?.[0];

      if (!frontal || !perfil) {
        res.status(400).json({
          error: "Envie uma foto frontal e uma foto lateral para gerar o projeto."
        });
        return;
      }

      const payload = normalizeForm(req.body);
      validatePayload(payload);

      const analysis = await buildAnalysis(payload, frontal.path, perfil.path);
      const recommendations = buildRecommendations(payload, analysis);
      const previewImage = await generatePreviewImage({
        payload,
        analysis,
        recommendations,
        frontalPath: frontal.path
      });
      const pdfPath = await generatePdf({
        payload,
        analysis,
        recommendations,
        previewImagePath: previewImage.absolutePath
      });
      const emailResult = await sendEmailWithPdf(payload, pdfPath);

      const id = uuidv4();
      const record = {
        id,
        createdAt: new Date().toISOString(),
        usuario: payload,
        analise: analysis,
        recomendacoes: recommendations,
        previewUrl: previewImage.publicUrl,
        pdfUrl: publicFileUrl(pdfPath),
        email: emailResult
      };

      jobs.set(id, record);

      res.status(201).json(record);
    } catch (error) {
      const statusCode = error.statusCode || 500;
      res.status(statusCode).json({
        error: error.message || "Não foi possível gerar o projeto de visagismo."
      });
    }
  }
);

app.use((error, _req, res, _next) => {
  res.status(400).json({
    error: error.message || "Ocorreu um erro ao processar os dados enviados."
  });
});

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Visagismo IA rodando em ${baseUrl}`);
  });
}

function normalizeForm(body) {
  return {
    nome: (body.nome || "").trim(),
    email: (body.email || "").trim(),
    tipoCabelo: (body.tipoCabelo || "").trim(),
    comprimentoAtual: (body.comprimentoAtual || "").trim(),
    barba: (body.barba || "").trim(),
    preferencia: (body.preferencia || "").trim(),
    objetivo: (body.objetivo || "").trim(),
    observacoes: (body.observacoes || "").trim()
  };
}

function validatePayload(payload) {
  const requiredFields = [
    ["nome", "Informe o nome do cliente."],
    ["email", "Informe o e-mail do cliente."],
    ["tipoCabelo", "Selecione o tipo de cabelo."],
    ["comprimentoAtual", "Selecione o comprimento atual do cabelo."],
    ["barba", "Selecione a opção de barba."],
    ["preferencia", "Selecione a preferência de estilo."],
    ["objetivo", "Selecione o objetivo principal."]
  ];

  for (const [field, message] of requiredFields) {
    if (!payload[field]) {
      const error = new Error(message);
      error.statusCode = 400;
      throw error;
    }
  }
}

async function buildAnalysis(payload, frontalPath, perfilPath) {
  const [frontalMeta, perfilMeta] = await Promise.all([
    sharp(frontalPath).metadata(),
    sharp(perfilPath).metadata()
  ]);

  const frontalRatio = safeRatio(frontalMeta.width, frontalMeta.height);
  const profileRatio = safeRatio(perfilMeta.width, perfilMeta.height);
  const faceShape = inferFaceShape(frontalRatio, profileRatio);
  const harmony = inferHarmony(payload.preferencia, payload.objetivo);

  return {
    formatoRosto: faceShape,
    proporcoesFaciais: describeProportions(frontalRatio, profileRatio),
    leituraVisual: [
      `Estrutura facial percebida como ${faceShape.toLowerCase()}.`,
      `Direção de estilo com ênfase ${harmony.toLowerCase()}.`,
      `Compatibilidade observada entre cabelo ${payload.tipoCabelo.toLowerCase()} e objetivo "${payload.objetivo.toLowerCase()}".`
    ],
    barbaAtual: describeBeard(payload.barba),
    cabeloAtual: `Cabelo ${payload.tipoCabelo.toLowerCase()} com comprimento ${payload.comprimentoAtual.toLowerCase()}.`,
    scoreConfianca: 0.82
  };
}

function buildRecommendations(payload, analysis) {
  const corte = chooseHaircut(payload, analysis.formatoRosto);
  const barba = chooseBeard(payload, analysis.formatoRosto);
  const styling = chooseStyling(payload);
  const produtos = chooseProducts(payload.tipoCabelo, payload.barba);

  return {
    corte,
    barba,
    estilo: styling,
    manutencao: [
      "Revisar o corte a cada 20 a 30 dias para preservar o desenho.",
      "Usar finalizador leve para manter textura e controle sem pesar.",
      "Fotografar novamente após o ajuste para comparar evolução estética."
    ],
    produtos
  };
}

async function generatePreviewImage({ payload, analysis, recommendations, frontalPath }) {
  const fileName = `${Date.now()}-preview.png`;
  const absolutePath = path.join(generatedDir, fileName);
  const frontalBuffer = await sharp(frontalPath)
    .resize(460, 520, { fit: "cover", position: "attention" })
    .jpeg({ quality: 88 })
    .toBuffer();
  const encodedFrontal = frontalBuffer.toString("base64");

  const svg = `
    <svg width="1200" height="900" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0%" x2="100%" y1="0%" y2="100%">
          <stop offset="0%" stop-color="#f6efe5" />
          <stop offset="100%" stop-color="#d9c7b0" />
        </linearGradient>
      </defs>
      <rect width="1200" height="900" fill="url(#bg)" />
      <rect x="52" y="52" width="1096" height="796" rx="34" fill="#fffaf4" opacity="0.92" />
      <text x="90" y="120" font-family="Arial" font-size="42" fill="#2c221b" font-weight="700">Proposta de Visagismo</text>
      <text x="90" y="162" font-family="Arial" font-size="24" fill="#735c48">${escapeXml(payload.nome)} • ${escapeXml(payload.objetivo)}</text>
      <image x="90" y="210" width="460" height="520" href="data:image/jpeg;base64,${encodedFrontal}" />
      <rect x="590" y="210" width="500" height="140" rx="24" fill="#efe1d0" />
      <text x="620" y="258" font-family="Arial" font-size="24" fill="#3a2d24" font-weight="700">Leitura Facial</text>
      <text x="620" y="298" font-family="Arial" font-size="20" fill="#4e3d31">Formato percebido: ${escapeXml(analysis.formatoRosto)}</text>
      <text x="620" y="332" font-family="Arial" font-size="20" fill="#4e3d31">Direção estética: ${escapeXml(payload.preferencia)}</text>
      <rect x="590" y="380" width="500" height="350" rx="24" fill="#2f241d" />
      <text x="620" y="430" font-family="Arial" font-size="26" fill="#f4e8da" font-weight="700">Indicação Principal</text>
      <text x="620" y="474" font-family="Arial" font-size="20" fill="#f7efe6">${escapeXml(recommendations.corte)}</text>
      <text x="620" y="522" font-family="Arial" font-size="22" fill="#dbc1a4" font-weight="700">Barba</text>
      <text x="620" y="556" font-family="Arial" font-size="20" fill="#f7efe6">${escapeXml(recommendations.barba)}</text>
      <text x="620" y="604" font-family="Arial" font-size="22" fill="#dbc1a4" font-weight="700">Estilo</text>
      <text x="620" y="638" font-family="Arial" font-size="20" fill="#f7efe6">${escapeXml(recommendations.estilo)}</text>
      <text x="90" y="790" font-family="Arial" font-size="22" fill="#5f4b3d">MVP pronto para evoluir com geração visual por IA externa.</text>
    </svg>
  `;

  await sharp(Buffer.from(svg)).png().toFile(absolutePath);

  return {
    absolutePath,
    publicUrl: publicFileUrl(absolutePath)
  };
}

async function generatePdf({ payload, analysis, recommendations, previewImagePath }) {
  const fileName = `${Date.now()}-projeto-visagismo.pdf`;
  const absolutePath = path.join(generatedDir, fileName);

  await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 42 });
    const stream = fs.createWriteStream(absolutePath);

    doc.pipe(stream);
    doc.font("Helvetica-Bold").fontSize(24).fillColor("#2c221b").text("Projeto de Visagismo Automatizado");
    doc.moveDown(0.5);
    doc.font("Helvetica").fontSize(11).fillColor("#5d4a3b").text(`Gerado em ${formatDate(new Date())}`);
    doc.moveDown();

    sectionTitle(doc, "Dados do cliente");
    doc.font("Helvetica").fontSize(12).fillColor("#222")
      .text(`Nome: ${payload.nome}`)
      .text(`E-mail: ${payload.email}`)
      .text(`Tipo de cabelo: ${payload.tipoCabelo}`)
      .text(`Comprimento atual: ${payload.comprimentoAtual}`)
      .text(`Barba: ${payload.barba}`)
      .text(`Preferência: ${payload.preferencia}`)
      .text(`Objetivo: ${payload.objetivo}`);

    if (payload.observacoes) {
      doc.text(`Observações: ${payload.observacoes}`);
    }

    doc.moveDown();
    sectionTitle(doc, "Análise facial resumida");
    doc.font("Helvetica").fontSize(12)
      .text(`Formato do rosto: ${analysis.formatoRosto}`)
      .text(`Proporções faciais: ${analysis.proporcoesFaciais}`)
      .text(`Leitura do cabelo atual: ${analysis.cabeloAtual}`)
      .text(`Leitura da barba atual: ${analysis.barbaAtual}`);

    analysis.leituraVisual.forEach((item) => {
      doc.text(`- ${item}`);
    });

    doc.moveDown();
    sectionTitle(doc, "Recomendações");
    doc.text(`Corte sugerido: ${recommendations.corte}`);
    doc.text(`Sugestão de barba: ${recommendations.barba}`);
    doc.text(`Direção de estilo: ${recommendations.estilo}`);

    doc.moveDown(0.5);
    doc.font("Helvetica-Bold").text("Manutenção");
    doc.font("Helvetica");
    recommendations.manutencao.forEach((item) => {
      doc.text(`- ${item}`);
    });

    doc.moveDown(0.5);
    doc.font("Helvetica-Bold").text("Produtos indicados");
    doc.font("Helvetica");
    recommendations.produtos.forEach((item) => {
      doc.text(`- ${item}`);
    });

    if (doc.y > 560) {
      doc.addPage();
    }

    doc.moveDown();
    sectionTitle(doc, "Simulação visual");
    doc.image(previewImagePath, {
      fit: [500, 320],
      align: "center",
      valign: "center"
    });

    doc.end();

    stream.on("finish", resolve);
    stream.on("error", reject);
  });

  return absolutePath;
}

async function sendEmailWithPdf(payload, pdfPath) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return {
      sent: false,
      reason: "SMTP não configurado. O PDF ficou disponível para download manual.",
      fallbackPdfUrl: publicFileUrl(pdfPath)
    };
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE).toLowerCase() === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });

  await transporter.sendMail({
    from: process.env.MAIL_FROM || "Visagismo IA <no-reply@visagismoia.com>",
    to: payload.email,
    subject: "Seu projeto de visagismo está pronto",
    text: `Olá, ${payload.nome}. Seu PDF de visagismo foi gerado com sucesso.`,
    attachments: [
      {
        filename: "projeto-visagismo.pdf",
        path: pdfPath
      }
    ]
  });

  return {
    sent: true,
    recipient: payload.email
  };
}

function chooseHaircut(payload, faceShape) {
  const matrix = {
    Oval: "Degradê baixo com topo texturizado para preservar equilíbrio natural.",
    Redondo: "Laterais mais curtas e volume superior para alongar a leitura facial.",
    Quadrado: "Corte com textura controlada e laterais limpas para valorizar ângulos fortes.",
    Retangular: "Comprimento médio no topo com laterais moderadas para evitar alongamento excessivo."
  };

  const base = matrix[faceShape] || "Corte classico com topo estruturado e contorno limpo.";

  if (payload.tipoCabelo === "Cacheado" || payload.tipoCabelo === "Crespo") {
    return `${base} Priorizar definição natural e desenho respeitando o volume do fio.`;
  }

  if (payload.preferencia === "Ousado") {
    return `${base} Pode receber acabamento com risco discreto ou textura mais marcada.`;
  }

  return base;
}

function chooseBeard(payload, faceShape) {
  if (payload.barba === "Sem barba") {
    return "Manter rosto limpo ou sombra curta para destacar maçãs do rosto e mandíbula.";
  }

  if (faceShape === "Redondo") {
    return "Barba curta nas laterais e maior definição no queixo para alongar a face.";
  }

  if (faceShape === "Retangular") {
    return "Barba mais contida na ponta, com laterais bem acabadas para equilibrar altura facial.";
  }

  return "Barba curta a média com contornos suaves e acabamento frequente para reforçar sofisticação.";
}

function chooseStyling(payload) {
  const combinations = {
    Social: "Imagem elegante, acessível e fácil de sustentar no dia a dia profissional.",
    Moderno: "Visual atual com contraste limpo, textura e presença contemporânea.",
    Ousado: "Leitura marcante, autoral e com mais personalidade visual."
  };

  return `${combinations[payload.preferencia] || "Visual equilibrado e versátil."} Objetivo percebido: ${payload.objetivo}.`;
}

function chooseProducts(hairType, beard) {
  const items = ["Pomada matte de fixação leve", "Spray de textura suave"];

  if (hairType === "Cacheado" || hairType === "Crespo") {
    items.unshift("Creme ativador de cachos ou leave-in nutritivo");
  } else {
    items.unshift("Protetor térmico para secagem e modelagem");
  }

  if (beard !== "Sem barba") {
    items.push("Óleo de barba com toque seco");
  }

  return items;
}

function inferFaceShape(frontalRatio, profileRatio) {
  if (frontalRatio >= 0.82 && profileRatio >= 0.72) {
    return "Quadrado";
  }

  if (frontalRatio <= 0.7) {
    return "Retangular";
  }

  if (frontalRatio > 0.7 && frontalRatio < 0.78) {
    return "Oval";
  }

  return "Redondo";
}

function inferHarmony(preference, goal) {
  if (preference === "Ousado" || /estiloso|impactante/i.test(goal)) {
    return "em contraste e personalidade";
  }

  if (preference === "Social" || /sério|serio|profissional|autoridade/i.test(goal)) {
    return "em sobriedade e autoridade";
  }

  return "em leveza e contemporaneidade";
}

function describeProportions(frontalRatio, profileRatio) {
  return `Relação frontal ${frontalRatio.toFixed(2)} e lateral ${profileRatio.toFixed(2)}, indicando boa base para distribuição de volume e linhas de contorno.`;
}

function describeBeard(value) {
  if (value === "Sem barba") {
    return "Ausência de barba, com foco total na moldura facial pelo corte.";
  }

  return `Presença de ${value.toLowerCase()}, com potencial de ajuste para reforçar o objetivo estético.`;
}

function safeRatio(width, height) {
  if (!width || !height) {
    return 0.75;
  }

  return width / height;
}

function sectionTitle(doc, text) {
  doc.font("Helvetica-Bold").fontSize(14).fillColor("#2c221b").text(text);
  doc.moveDown(0.4);
  doc.fillColor("#222");
}

function publicFileUrl(filePath) {
  const relative = path.relative(rootDir, filePath).split(path.sep).join("/");
  return `${baseUrl}/${relative}`;
}

function formatDate(date) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "full",
    timeStyle: "short"
  }).format(date);
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

module.exports = { app };

