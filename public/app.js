const chatMessages = document.getElementById("chatMessages");
const form = document.getElementById("visagismoForm");
const resultSection = document.getElementById("result");
const resultContent = document.getElementById("resultContent");
const previewImage = document.getElementById("previewImage");
const pdfLink = document.getElementById("pdfLink");

const conversation = [
  {
    type: "bot",
    text: "Olá. Vou montar seu projeto de visagismo. Primeiro, me diga seu nome e seu e-mail para entrega."
  },
  {
    type: "user",
    text: "Posso preencher logo abaixo e anexar minhas fotos frontal e lateral."
  },
  {
    type: "bot",
    text: "Perfeito. Depois disso eu analiso formato do rosto, proporções faciais, leitura de cabelo e barba e gero o PDF final."
  }
];

conversation.forEach(renderMessage);

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = form.querySelector("button");
  button.disabled = true;
  button.textContent = "Gerando projeto...";

  try {
    const formData = new FormData(form);
    const response = await fetch("/api/visagismo", {
      method: "POST",
      body: formData
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Não foi possível concluir a análise.");
    }

    renderResult(data);
    resultSection.classList.remove("hidden");
    resultSection.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    alert(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Gerar projeto de visagismo";
  }
});

function renderMessage(message) {
  const item = document.createElement("div");
  item.className = `message message--${message.type}`;
  item.textContent = message.text;
  chatMessages.appendChild(item);
}

function renderResult(data) {
  previewImage.src = data.previewUrl;
  pdfLink.href = data.pdfUrl;

  resultContent.innerHTML = `
    <section>
      <h3>Análise facial</h3>
      <p><strong>Formato do rosto:</strong> ${data.analise.formatoRosto}</p>
      <p><strong>Proporções:</strong> ${data.analise.proporcoesFaciais}</p>
      <p><strong>Leitura do cabelo:</strong> ${data.analise.cabeloAtual}</p>
      <p><strong>Leitura da barba:</strong> ${data.analise.barbaAtual}</p>
    </section>
    <section>
      <h3>Recomendações de visagismo</h3>
      <p><strong>Corte:</strong> ${data.recomendacoes.corte}</p>
      <p><strong>Barba:</strong> ${data.recomendacoes.barba}</p>
      <p><strong>Estilo:</strong> ${data.recomendacoes.estilo}</p>
    </section>
    <section>
      <h3>Dicas adicionais</h3>
      <p>${data.recomendacoes.manutencao.join("<br />")}</p>
      <p><strong>Produtos:</strong> ${data.recomendacoes.produtos.join(", ")}</p>
      <p><strong>Entrega por e-mail:</strong> ${
        data.email.sent
          ? `enviado para ${data.email.recipient}`
          : `${data.email.reason} Você pode baixar pelo link acima.`
      }</p>
    </section>
  `;
}
