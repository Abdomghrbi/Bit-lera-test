import { ensureWallet, getBitliraConfig, supabaseAdmin } from './_supabase.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' })
  }

  try {
    const {
      telegramId,
      username,
      firstName,
      amount,
      memo = 'شحن تجريبي',
      expiresIn = '15'
    } = req.body || {}

    const numericAmount = Number(amount)
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ message: 'المبلغ يجب أن يكون أكبر من صفر' })
    }

    const { baseUrl, apiKey } = getBitliraConfig()
    if (!apiKey) {
      return res.status(500).json({ message: 'BITLIRA_API_KEY غير مضبوط على الخادم' })
    }

    const wallet = await ensureWallet({ telegramId, username, firstName })
    const transactionId = `bl_${wallet.telegram_id}_${Date.now()}`

    const response = await fetch(`${baseUrl}/gateway/invoice`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey
      },
      body: JSON.stringify({
        transactionId,
        amount: numericAmount,
        memo,
        expiresIn: String(expiresIn)
      })
    })

    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return res.status(response.status).json({
        message: 'فشل إنشاء الفاتورة من Bitlira',
        details: data
      })
    }

    const { error: insertError } = await supabaseAdmin
      .from('bitlira_transactions')
      .insert({
        wallet_id: wallet.id,
        transaction_id: transactionId,
        type: 'deposit',
        amount: numericAmount,
        status: data.status || 'PENDING',
        memo,
        qr: data.qr || null,
        link: data.link || null,
        credited: false,
        raw_response: data
      })

    if (insertError) {
      return res.status(500).json({ message: 'تعذر حفظ الفاتورة في قاعدة البيانات' })
    }

    return res.status(200).json({
      wallet,
      transactionId,
      status: data.status || 'PENDING',
      qr: data.qr,
      link: data.link
    })
  } catch (err) {
    return res.status(500).json({ message: err.message || 'خطأ داخلي' })
  }
}
