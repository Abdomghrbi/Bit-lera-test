<script setup>
import { ref, onMounted } from 'vue'

const tg = window.Telegram?.WebApp
const telegramId = ref('')
const username = ref('')
const firstName = ref('')

const balanceLira = ref(0)
const amount = ref(1000)
const memo = ref('شحن تجريبي')
const expiresIn = ref('15')

const loading = ref(false)
const errorMsg = ref('')
const infoMsg = ref('')
const invoiceResult = ref(null)

const payRrn = ref('')
const payTxId = ref('')
const payMobile = ref('+963')
const payStatus = ref('SUCCESS')
const payResult = ref(null)

onMounted(() => {
  if (tg) {
    tg.ready()
    tg.expand()
    const u = tg.initDataUnsafe?.user
    if (u?.id) {
      telegramId.value = String(u.id)
      username.value = u.username || ''
      firstName.value = u.first_name || ''
    }
  }
  if (!telegramId.value) {
    telegramId.value = '100001' // معرّف افتراضي للاختبار خارج تلغرام
  }
})

function openPaymentLink(url) {
  if (!url) return
  if (tg?.openLink) {
    tg.openLink(url)
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

async function createInvoice() {
  loading.value = true
  errorMsg.value = ''
  infoMsg.value = ''
  try {
    const res = await fetch('/api/bitlira/invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        telegramId: Number(telegramId.value),
        username: username.value || null,
        firstName: firstName.value || null,
        amount: Number(amount.value),
        memo: memo.value,
        expiresIn: String(expiresIn.value)
      })
    })
    const data = await res.json()
    if (!res.ok) {
      throw new Error(data.details?.message || data.message || `HTTP ${res.status}`)
    }
    invoiceResult.value = data
    payTxId.value = data.transactionId || ''
    if (data.wallet?.balance_lira !== undefined) {
      balanceLira.value = Number(data.wallet.balance_lira)
    }
    infoMsg.value = 'تم إنشاء الفاتورة بنجاح'
  } catch (e) {
    errorMsg.value = e.message
  } finally {
    loading.value = false
  }
}

async function syncPayments() {
  loading.value = true
  errorMsg.value = ''
  infoMsg.value = ''
  try {
    const res = await fetch('/api/bitlira/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    })
    const data = await res.json()
    if (!res.ok) {
      throw new Error(data.details?.message || data.message || `HTTP ${res.status}`)
    }
    infoMsg.value = `تمت المزامنة: ${data.synced} عملية، المؤكدة: ${data.confirmedCount}`
  } catch (e) {
    errorMsg.value = e.message
  } finally {
    loading.value = false
  }
}

async function submitPayInvoice() {
  loading.value = true
  errorMsg.value = ''
  infoMsg.value = ''
  payResult.value = null
  try {
    const res = await fetch('/api/bitlira/pay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        telegramId: Number(telegramId.value),
        rrn: payRrn.value.trim(),
        transactionId: payTxId.value.trim() || undefined,
        qr: invoiceResult.value?.qr || undefined,
        status: payStatus.value,
        mobileNumber: payMobile.value.trim(),
        amount: Number(amount.value) || 0,
        metaData: [{ key: 'source', value: 'bit-lera-test' }]
      })
    })
    const data = await res.json()
    if (!res.ok) {
      throw new Error(data.details?.message || data.message || `HTTP ${res.status}`)
    }
    payResult.value = data
    infoMsg.value = `نتيجة الدفع: ${data.status}`
  } catch (e) {
    errorMsg.value = e.message
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-neutral-950 text-neutral-100 p-4 max-w-xl mx-auto space-y-4" dir="rtl">
    <header class="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 flex items-center justify-between">
      <div>
        <p class="text-xs text-neutral-400">محفظة Bitlira التجريبية</p>
        <h1 class="text-2xl font-bold">{{ balanceLira }} <span class="text-sm text-emerald-400">ليرة</span></h1>
      </div>
      <button
        :disabled="loading"
        @click="syncPayments"
        class="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-sm font-medium"
      >
        مزامنة
      </button>
    </header>

    <p v-if="infoMsg" class="text-sm bg-emerald-950/60 border border-emerald-700 text-emerald-200 rounded-xl p-3">
      {{ infoMsg }}
    </p>
    <p v-if="errorMsg" class="text-sm bg-red-950/60 border border-red-700 text-red-200 rounded-xl p-3 break-words">
      {{ errorMsg }}
    </p>

    <section class="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 space-y-3">
      <h2 class="font-semibold">1. إنشاء فاتورة (Create Invoice)</h2>
      <div class="grid grid-cols-2 gap-2">
        <input v-model="telegramId" type="text" placeholder="Telegram ID" class="bg-neutral-950 border border-neutral-700 rounded-xl p-2.5 text-sm" />
        <input v-model.number="amount" type="number" min="1" placeholder="المبلغ" class="bg-neutral-950 border border-neutral-700 rounded-xl p-2.5 text-sm" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input v-model="memo" type="text" placeholder="ملاحظة" class="bg-neutral-950 border border-neutral-700 rounded-xl p-2.5 text-sm" />
        <input v-model="expiresIn" type="text" placeholder="المدة بالدقائق" class="bg-neutral-950 border border-neutral-700 rounded-xl p-2.5 text-sm" />
      </div>
      <button
        :disabled="loading"
        @click="createInvoice"
        class="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 font-medium"
      >
        {{ loading ? 'جاري التنفيذ...' : 'إنشاء فاتورة' }}
      </button>

      <div v-if="invoiceResult" class="bg-neutral-950 border border-neutral-800 rounded-xl p-3 space-y-2 text-xs">
        <p>رقم العملية: <span class="font-mono">{{ invoiceResult.transactionId }}</span></p>
        <p>الحالة: {{ invoiceResult.status }}</p>
        <button
          v-if="invoiceResult.link"
          @click="openPaymentLink(invoiceResult.link)"
          class="w-full py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-sm"
        >
          فتح رابط الدفع
        </button>
        <textarea v-if="invoiceResult.qr" readonly rows="3" class="w-full bg-neutral-900 border border-neutral-800 rounded-lg p-2 font-mono">{{ invoiceResult.qr }}</textarea>
      </div>
    </section>

    <section class="bg-neutral-900 border border-neutral-800 rounded-2xl p-4 space-y-3">
      <h2 class="font-semibold">2. اختبار دفع فاتورة (Pay Invoice)</h2>
      <input v-model="payRrn" type="text" placeholder="RRN (مرجع خارجي)" class="w-full bg-neutral-950 border border-neutral-700 rounded-xl p-2.5 text-sm" />
      <div class="grid grid-cols-2 gap-2">
        <input v-model="payTxId" type="text" placeholder="transactionId" class="bg-neutral-950 border border-neutral-700 rounded-xl p-2.5 text-sm" />
        <input v-model="payMobile" type="text" placeholder="+963..." class="bg-neutral-950 border border-neutral-700 rounded-xl p-2.5 text-sm" />
      </div>
      <select v-model="payStatus" class="w-full bg-neutral-950 border border-neutral-700 rounded-xl p-2.5 text-sm">
        <option value="SUCCESS">SUCCESS</option>
        <option value="FAILED">FAILED</option>
      </select>
      <button
        :disabled="loading || !payRrn || !payMobile"
        @click="submitPayInvoice"
        class="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 font-medium"
      >
        إرسال Pay Invoice
      </button>
      <pre v-if="payResult" class="bg-neutral-950 border border-neutral-800 rounded-xl p-3 text-xs overflow-x-auto">{{ JSON.stringify(payResult, null, 2) }}</pre>
    </section>
  </div>
</template>
