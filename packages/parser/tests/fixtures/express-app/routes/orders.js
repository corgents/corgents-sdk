const express = require('express');
const router = express.Router();

router.get('/', (req, res) => {
    const { status } = req.query;
    res.json({ orders: [], status });
});

router.post('/:orderId/cancel', (req, res) => {
    const { reason } = req.body;
    res.json({ orderId: req.params.orderId, cancelled: true, reason });
});

module.exports = router;
