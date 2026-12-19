import { ensureWallet, getBitliraConfig, supabaseAdmin } from './_supabase.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' })
  }

  try {
    const {
      telegramId,
      rrn,
      transactionId,
      qr,
      status = 'SUCCESS',
      mobileNumber,
      metaData = [],
      amount = 0
    } = req.body || {}

    if (!rrn || !mobileNumber) {
      return res.status(400).json({ message: 'rrn و mobileNumber مطلوبان' })
    }

    const { baseUrl, apiKey } = getBitliraConfig()
    if (!apiKey) {
      return res.status(500).json({ message: 'BITLIRA_API_KEY غير مضبوط على الخادم' })
    }

    const wallet = await ensureWallet({ telegramId })
    const txRef = transactionId || qr
    const safeMeta = Array.isArray(metaData) ? metaData : []

    const response = await fetch(`${baseUrl}/gateway/pay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey
      },
      body: JSON.stringify({
        rrn,
        transactionId: txRef,
        status,
        mobileNumber,
        metaData: safeMeta
      })
    })

    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return res.status(response.status).json({
        message: 'فشل تنفيذ الدفع من Bitlira',
        details: data
      })
    }

    const localTxId = transactionId || `pay_${Date.now()}`
    await supabaseAdmin
      .from('bitlira_transactions')
      .upsert(
        {
          wallet_id: wallet.id,
          transaction_id: localTxId,
          rrn,
          type: 'pay',
          amount: Number(amount) || 0,
          status: data.status || 'QUEUED',
          qr: qr || null,
          raw_response: data
        },
        { onConflict: 'transaction_id' }
      )

    return res.status(200).json({
      transactionId: localTxId,
      status: data.status || 'QUEUED',
      raw: data
    })
  } catch (err) {
    return res.status(500).json({ message: err.message || 'خطأ داخلي' })
  }
}
