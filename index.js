
const express = require("express");
const fs = require("fs");
const path = require("path");
const { 
  Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder, 
  PermissionFlagsBits, EmbedBuilder 
} = require("discord.js");
require("dotenv").config();

const app = express();
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static("public"));
app.set("view engine", "ejs");

const DATA_DIR = path.join(__dirname, "data");
const PRODUCTS_FILE = path.join(DATA_DIR, "products.json");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
if (!fs.existsSync(PRODUCTS_FILE)) fs.writeFileSync(PRODUCTS_FILE, "[]");
if (!fs.existsSync(CONFIG_FILE)) fs.writeFileSync(CONFIG_FILE, JSON.stringify({ logChannelId: null }, null, 2));

function readProducts() {
  return JSON.parse(fs.readFileSync(PRODUCTS_FILE, "utf8"));
}
function saveProducts(products) {
  fs.writeFileSync(PRODUCTS_FILE, JSON.stringify(products, null, 2));
}
function readConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
}
function saveConfig(config) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2));
}
function finalPrice(product) {
  const price = Number(product.price || 0);
  const discount = Number(product.discount || 0);
  return Math.max(0, price - (price * discount / 100)).toFixed(2);
}

app.get("/", (req, res) => {
  res.render("index", {
    storeName: process.env.STORE_NAME || "AEON STORE",
    products: readProducts(),
    finalPrice
  });
});

app.get("/api/products", (req, res) => {
  res.json(readProducts());
});

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const commands = [
  new SlashCommandBuilder().setName("ping").setDescription("Check bot status"),
  new SlashCommandBuilder()
    .setName("add-product")
    .setDescription("Add product to website")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(o => o.setName("name").setDescription("Product name").setRequired(true))
    .addNumberOption(o => o.setName("price").setDescription("Product price").setRequired(true))
    .addStringOption(o => o.setName("description").setDescription("Product description").setRequired(true))
    .addIntegerOption(o => o.setName("stock").setDescription("Product stock").setRequired(true))
    .addStringOption(o => o.setName("image").setDescription("Image URL").setRequired(false)),
  new SlashCommandBuilder()
    .setName("remove-product")
    .setDescription("Remove product from website")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(o => o.setName("name").setDescription("Product name").setRequired(true)),
  new SlashCommandBuilder()
    .setName("discount")
    .setDescription("Set product discount percentage")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(o => o.setName("name").setDescription("Product name").setRequired(true))
    .addIntegerOption(o => o.setName("percent").setDescription("Discount percent").setRequired(true)),
  new SlashCommandBuilder()
    .setName("stock")
    .setDescription("Change product stock")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(o => o.setName("name").setDescription("Product name").setRequired(true))
    .addIntegerOption(o => o.setName("amount").setDescription("New stock").setRequired(true)),
  new SlashCommandBuilder().setName("list-products").setDescription("Show all products"),
  new SlashCommandBuilder()
    .setName("set-channel")
    .setDescription("Set product status channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption(o => o.setName("channel").setDescription("Status channel").setRequired(true)),
  new SlashCommandBuilder().setName("store-link").setDescription("Send store website link")
].map(c => c.toJSON());

async function registerCommands() {
  if (!process.env.DISCORD_TOKEN || !process.env.CLIENT_ID) {
    console.log("Slash commands not deployed: missing DISCORD_TOKEN or CLIENT_ID");
    return;
  }
  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  if (process.env.GUILD_ID) {
    await rest.put(Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID), { body: commands });
    console.log("Guild slash commands deployed");
  } else {
    await rest.put(Routes.applicationCommands(process.env.CLIENT_ID), { body: commands });
    console.log("Global slash commands deployed");
  }
}

async function sendLog(message) {
  try {
    const config = readConfig();
    if (!config.logChannelId) return;
    const channel = await client.channels.fetch(config.logChannelId).catch(() => null);
    if (channel) channel.send(message);
  } catch (err) {
    console.error(err);
  }
}

client.once("ready", async () => {
  console.log(`${client.user.tag} online`);
  await registerCommands().catch(console.error);
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;
  const products = readProducts();

  if (interaction.commandName === "ping") {
    return interaction.reply({ content: "✅ Bot is online", ephemeral: true });
  }

  if (interaction.commandName === "store-link") {
    const url = process.env.STORE_URL || "ضع رابط موقعك في STORE_URL داخل Variables";
    return interaction.reply(`🌐 رابط المتجر: ${url}`);
  }

  if (interaction.commandName === "add-product") {
    const name = interaction.options.getString("name");
    const price = interaction.options.getNumber("price");
    const description = interaction.options.getString("description");
    const stock = interaction.options.getInteger("stock");
    const image = interaction.options.getString("image") || "";
    const exists = products.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (exists) return interaction.reply({ content: "❌ المنتج موجود بالفعل", ephemeral: true });
    products.push({ id: Date.now().toString(), name, price, description, stock, discount: 0, image });
    saveProducts(products);
    await sendLog(`🟢 تم إضافة منتج جديد: **${name}** | السعر: ${price} | المخزون: ${stock}`);
    return interaction.reply(`✅ تم إضافة المنتج **${name}** للموقع`);
  }

  if (interaction.commandName === "remove-product") {
    const name = interaction.options.getString("name");
    const index = products.findIndex(p => p.name.toLowerCase() === name.toLowerCase());
    if (index === -1) return interaction.reply({ content: "❌ المنتج غير موجود", ephemeral: true });
    const removed = products.splice(index, 1)[0];
    saveProducts(products);
    await sendLog(`🔴 تم حذف المنتج: **${removed.name}**`);
    return interaction.reply(`✅ تم حذف المنتج **${removed.name}**`);
  }

  if (interaction.commandName === "discount") {
    const name = interaction.options.getString("name");
    const percent = interaction.options.getInteger("percent");
    const product = products.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (!product) return interaction.reply({ content: "❌ المنتج غير موجود", ephemeral: true });
    product.discount = Math.max(0, Math.min(100, percent));
    saveProducts(products);
    await sendLog(`🏷️ تم وضع خصم **${product.discount}%** على المنتج: **${product.name}**`);
    return interaction.reply(`✅ تم وضع خصم ${product.discount}% على **${product.name}**`);
  }

  if (interaction.commandName === "stock") {
    const name = interaction.options.getString("name");
    const amount = interaction.options.getInteger("amount");
    const product = products.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (!product) return interaction.reply({ content: "❌ المنتج غير موجود", ephemeral: true });
    product.stock = Math.max(0, amount);
    saveProducts(products);
    await sendLog(`📦 تم تحديث مخزون **${product.name}** إلى: **${product.stock}**`);
    return interaction.reply(`✅ تم تحديث مخزون **${product.name}** إلى ${product.stock}`);
  }

  if (interaction.commandName === "list-products") {
    if (!products.length) return interaction.reply("لا يوجد منتجات حاليًا.");
    const embed = new EmbedBuilder().setTitle("🛒 Products").setColor("#8b5cf6");
    for (const p of products.slice(0, 20)) {
      embed.addFields({ name: p.name, value: `السعر: ${p.price} | الخصم: ${p.discount}% | المخزون: ${p.stock}`, inline: false });
    }
    return interaction.reply({ embeds: [embed] });
  }

  if (interaction.commandName === "set-channel") {
    const channel = interaction.options.getChannel("channel");
    const config = readConfig();
    config.logChannelId = channel.id;
    saveConfig(config);
    return interaction.reply(`✅ تم تحديد روم الحالات: ${channel}`);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Website running on port ${PORT}`);
});

if (process.env.DISCORD_TOKEN) {
  client.login(process.env.DISCORD_TOKEN).catch(console.error);
} else {
  console.log("No DISCORD_TOKEN found");
}
