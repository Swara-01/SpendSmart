// Use public DNS so the Atlas address can always be resolved
const dns = require("node:dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

require("dotenv").config();
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// ---------- Database ----------
mongoose
    .connect(process.env.MONGODB_URI)
    .then(() => console.log("MongoDB connected"))
    .catch((err) => {
        console.error("MongoDB connection failed:", err.message);
        process.exit(1);
    });

const transactionSchema = new mongoose.Schema(
    {
        type: { type: String, enum: ["income", "expense"], required: true },
        title: { type: String, required: true, trim: true, maxlength: 60 },
        amount: { type: Number, required: true, min: 0.01 },
        category: { type: String, required: true, trim: true },
        date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    },
    {
        timestamps: true,
        toJSON: {
            versionKey: false,
            // Send "id" and a numeric createdAt, like our frontend expects
            transform: (doc, ret) => {
                ret.id = ret._id.toString();
                ret.createdAt = new Date(ret.createdAt).getTime();
                delete ret._id;
                delete ret.updatedAt;
            },
        },
    }
);
const Transaction = mongoose.model("Transaction", transactionSchema);

// ---------- Helpers ----------
function validate(body) {
    const { type, title, amount, category, date } = body;
    if (!["income", "expense"].includes(type)) return "type must be income or expense";
    if (typeof title !== "string" || !title.trim()) return "title is required";
    if (typeof amount !== "number" || !(amount > 0)) return "amount must be a number greater than 0";
    if (typeof category !== "string" || !category.trim()) return "category is required";
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "date must look like 2026-12-25";
    return null;
}

// Catches errors from async routes so the server answers instead of crashing
const wrap = (fn) => (req, res) =>
    fn(req, res).catch((err) => {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    });

// ---------- Routes ----------
app.get("/api/transactions", wrap(async (req, res) => {
    const list = await Transaction.find().sort({ createdAt: -1 });
    res.json(list);
}));

app.post("/api/transactions", wrap(async (req, res) => {
    const error = validate(req.body);
    if (error) return res.status(400).json({ error });

    const { type, title, amount, category, date } = req.body;
    const tx = await Transaction.create({ type, title, amount, category, date });
    res.status(201).json(tx);
}));

app.put("/api/transactions/:id", wrap(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Transaction not found" });
    const error = validate(req.body);
    if (error) return res.status(400).json({ error });

    const { type, title, amount, category, date } = req.body;
    const tx = await Transaction.findByIdAndUpdate(
        req.params.id,
        { type, title, amount, category, date },
        { new: true, runValidators: true }
    );
    if (!tx) return res.status(404).json({ error: "Transaction not found" });
    res.json(tx);
}));

app.delete("/api/transactions/:id", wrap(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Transaction not found" });
    const tx = await Transaction.findByIdAndDelete(req.params.id);
    if (!tx) return res.status(404).json({ error: "Transaction not found" });
    res.status(204).end();
}));

// Delete everything (used by the "Clear all" button).
// Fine while this is a single-user learning project; with login (Step 5) it will only touch YOUR data.
app.delete("/api/transactions", wrap(async (req, res) => {
    await Transaction.deleteMany({});
    res.status(204).end();
}));

app.listen(PORT, () => console.log(`API running at http://localhost:${PORT}`));