<script setup>
import { ref, computed, onMounted } from 'vue'

const tg = window.Telegram?.WebApp
const telegramId = ref('')
const username = ref('')
const firstName = ref('')

const balanceLira = ref(0)
const hideBalance = ref(false)
const activeTab = ref('home') // 'home' | 'invoice' | 'pay' | 'logs'

const amount = ref(1000)
const memo = ref('شحن تجريبي')
const expiresIn = ref('15')

const loading = ref(false)
const errorMsg = ref('')
const infoMsg = ref('')
const invoiceResult = ref(null)
const history = ref([])

// حقول اختبار Pay Invoice
const payRrn = ref('')
const payTxId = ref('')
const payMobile = ref('+963')
const payStatus = ref('SUCCESS')
const payResult = ref(null)

const formattedBalance = computed(() => {
  if (hideBalance.value) return '••••'
  return Number(balanceLira.value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
})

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
    telegramId.value = '100001'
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

function pushLog(type, title, detail) {
  history.value.unshift({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    title,
    detail,
    time: new Date().toLocaleTimeString('ar-SY', { hour: '2-digit', minute: '2-digit' })
  })
}

async function safePost(url, payload) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(payload)
    })
    const rawText = await res.text()
    let data = {}
    try {
      data = rawText ? JSON.parse(rawText) : {}
    } catch {
      throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 160) || 'رد غير صالح'}`)
    }
    if (!res.ok) {
      throw new Error(data.details?.message || data.message || `HTTP ${res.status}`)
    }
    return data
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('انتهت مهلة الاتصال بالخادم (15s)')
    throw new Error(`فشل الاتصال بـ ${url}: ${e.message}`)
  } finally {
    clearTimeout(timer)
  }
}


async function createInvoice() {
  loading.value = true
  errorMsg.value = ''
  infoMsg.value = ''
  try {
    const data = await safePost('/api/bitlira/invoice', {
      telegramId: Number(telegramId.value),
      username: username.value || null,
      firstName: firstName.value || null,
      amount: Number(amount.value),
      memo: memo.value,
      expiresIn: String(expiresIn.value)
    })
    invoiceResult.value = data
    payTxId.value = data.transactionId || ''
    if (data.wallet?.balance_lira !== undefined) {
      balanceLira.value = Number(data.wallet.balance_lira)
    }
    infoMsg.value = 'تم إنشاء الفاتورة بنجاح'
    pushLog('invoice', `فاتورة ${amount.value} SYP`, data.transactionId || 'PENDING')
    activeTab.value = 'invoice'
  } catch (e) {
    errorMsg.value = e.message
    pushLog('error', 'فشل إنشاء الفاتورة', e.message)
  } finally {
    loading.value = false
  }
}

async function syncPayments() {
  loading.value = true
  errorMsg.value = ''
  infoMsg.value = ''
  try {
    const numericTgId = Number(telegramId.value)
    if (!Number.isFinite(numericTgId) || numericTgId <= 0) {
      throw new Error('telegramId غير صالح')
    }

    const data = await safePost('/api/bitlira/payments', {
      telegramId: numericTgId
    })

    if (data.wallet?.balance_lira !== undefined) {
      balanceLira.value = Number(data.wallet.balance_lira)
    }

    infoMsg.value = `تمت المزامنة: ${data.synced ?? 0} عملية، المؤكدة: ${data.confirmedCount ?? 0}`
    pushLog('sync', 'مزامنة المعاملات', `المؤكدة: ${data.confirmedCount ?? 0}`)
  } catch (e) {
    errorMsg.value = e.message
    pushLog('error', 'فشل المزامنة', e.message)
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
    const data = await safePost('/api/bitlira/pay', {
      telegramId: Number(telegramId.value),
      rrn: payRrn.value.trim(),
      transactionId: payTxId.value.trim() || undefined,
      qr: invoiceResult.value?.qr || undefined,
      status: payStatus.value,
      mobileNumber: payMobile.value.trim(),
      amount: Number(amount.value) || 0,
      metaData: [{ key: 'source', value: 'bit-lera-test' }]
    })
    payResult.value = data
    infoMsg.value = `نتيجة الدفع: ${data.status}`
    pushLog('pay', `دفع ${payStatus.value}`, data.transactionId || payRrn.value)
  } catch (e) {
    errorMsg.value = e.message
    pushLog('error', 'فشل الدفع', e.message)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-[#f4f2f9] text-slate-900 pb-24" dir="rtl">
    <!-- ترويسة بنفسجية مستوحاة من Bitlira -->
    <div class="bg-gradient-to-b from-[#4c2483] to-[#6335a6] text-white rounded-b-[28px] px-5 pt-6 pb-8 shadow-md">
      <div class="max-w-md mx-auto">
        <div class="flex items-center justify-between mb-6">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl bg-white text-[#4c2483] font-black flex items-center justify-center text-lg shadow">
              B
            </div>
            <div>
              <p class="text-xs text-purple-200">محفظة تجريبية</p>
              <h1 class="text-sm font-bold tracking-wide">Bitlira Mini App</h1>
            </div>
          </div>

          <button
            :disabled="loading"
            @click="syncPayments"
            class="px-3.5 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-xs font-semibold backdrop-blur disabled:opacity-50"
          >
            {{ loading ? 'مزامنة...' : 'مزامنة' }}
          </button>
        </div>

        <div class="text-center space-y-1">
          <div class="inline-flex items-center gap-2">
            <span class="text-3xl font-extrabold tracking-tight">{{ formattedBalance }}</span>
            <button
              @click="hideBalance = !hideBalance"
              class="text-xs px-2 py-0.5 rounded-md bg-white/15 text-purple-100"
            >
              {{ hideBalance ? 'إظهار' : 'إخفاء' }}
            </button>
          </div>
          <p class="text-xs text-purple-200">ID: {{ telegramId }}</p>
        </div>
      </div>
    </div>

    <main class="max-w-md mx-auto px-4 -mt-4 space-y-4">
      <!-- رسائل الحالة -->
      <p v-if="infoMsg" class="text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl p-3 font-medium">
        {{ infoMsg }}
      </p>
      <p v-if="errorMsg" class="text-xs bg-red-50 border border-red-200 text-red-700 rounded-2xl p-3 font-medium break-words">
        {{ errorMsg }}
      </p>

      <!-- بطاقة حساباتي (SYP) -->
      <section class="bg-white rounded-2xl p-4 shadow-sm border border-purple-100">
        <div class="flex items-center justify-between mb-3">
          <h2 class="text-sm font-bold text-slate-800">حساباتي</h2>
          <span class="text-[11px] text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-full font-semibold">
            Sandbox
          </span>
        </div>
        <div class="flex items-center justify-between bg-[#f8f6fc] rounded-xl px-3.5 py-3">
          <div class="flex items-center gap-2.5">
            <span class="w-7 h-7 rounded-full bg-emerald-500 text-white text-[10px] font-bold flex items-center justify-center">
              SYP
            </span>
            <span class="text-sm font-bold text-slate-800">SYP</span>
          </div>
          <span class="text-sm font-bold text-slate-700">{{ formattedBalance }}</span>
        </div>
      </section>

      <!-- شبكة الإجراءات السريعة -->
      <section v-if="activeTab === 'home'" class="space-y-4">
        <div class="bg-white rounded-2xl p-4 shadow-sm border border-purple-100 grid grid-cols-3 gap-3 text-center">
          <button
            @click="activeTab = 'invoice'"
            class="flex flex-col items-center gap-2 p-3 rounded-xl bg-[#f8f6fc] hover:bg-purple-50 transition"
          >
            <span class="w-10 h-10 rounded-full bg-[#4c2483]/10 text-[#4c2483] flex items-center justify-center font-bold">+</span>
            <span class="text-xs font-semibold text-slate-700">إيداع / فاتورة</span>
          </button>

          <button
            @click="activeTab = 'pay'"
            class="flex flex-col items-center gap-2 p-3 rounded-xl bg-[#f8f6fc] hover:bg-purple-50 transition"
          >
            <span class="w-10 h-10 rounded-full bg-[#4c2483]/10 text-[#4c2483] flex items-center justify-center font-bold">↗</span>
            <span class="text-xs font-semibold text-slate-700">دفع Pay</span>
          </button>

          <button
            @click="activeTab = 'logs'"
            class="flex flex-col items-center gap-2 p-3 rounded-xl bg-[#f8f6fc] hover:bg-purple-50 transition"
          >
            <span class="w-10 h-10 rounded-full bg-[#4c2483]/10 text-[#4c2483] flex items-center justify-center font-bold">≡</span>
            <span class="text-xs font-semibold text-slate-700">السجل</span>
          </button>
        </div>

        <div class="bg-white rounded-2xl p-4 shadow-sm border border-purple-100 space-y-3">
          <h3 class="text-sm font-bold text-slate-800">إنشاء فاتورة سريعة</h3>
          <div class="grid grid-cols-2 gap-2.5">
            <input v-model="telegramId" type="text" placeholder="Telegram ID" class="bg-[#f8f6fc] border border-purple-100 rounded-xl px-3 py-2.5 text-sm" />
            <input v-model.number="amount" type="number" min="1" placeholder="المبلغ" class="bg-[#f8f6fc] border border-purple-100 rounded-xl px-3 py-2.5 text-sm" />
          </div>
          <button
            :disabled="loading"
            @click="createInvoice"
            class="w-full py-3 rounded-full bg-[#4c2483] hover:bg-[#3c1b69] text-white text-sm font-bold disabled:opacity-50"
          >
            {{ loading ? 'جاري التنفيذ...' : 'إنشاء فاتورة' }}
          </button>
        </div>
      </section>

      <!-- تبويب الفاتورة -->
      <section v-if="activeTab === 'invoice'" class="bg-white rounded-2xl p-4 shadow-sm border border-purple-100 space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-bold text-slate-800">إنشاء فاتورة (Create Invoice)</h2>
          <button @click="activeTab = 'home'" class="text-xs text-[#4c2483] font-semibold">رجوع</button>
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <input v-model="telegramId" type="text" placeholder="Telegram ID" class="bg-[#f8f6fc] border border-purple-100 rounded-xl px-3 py-2.5 text-sm" />
          <input v-model.number="amount" type="number" min="1" placeholder="المبلغ" class="bg-[#f8f6fc] border border-purple-100 rounded-xl px-3 py-2.5 text-sm" />
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <input v-model="memo" type="text" placeholder="ملاحظة" class="bg-[#f8f6fc] border border-purple-100 rounded-xl px-3 py-2.5 text-sm" />
          <input v-model="expiresIn" type="text" placeholder="المدة بالدقائق" class="bg-[#f8f6fc] border border-purple-100 rounded-xl px-3 py-2.5 text-sm" />
        </div>
        <button
          :disabled="loading"
          @click="createInvoice"
          class="w-full py-3 rounded-full bg-[#4c2483] hover:bg-[#3c1b69] text-white text-sm font-bold disabled:opacity-50"
        >
          {{ loading ? 'جاري التنفيذ...' : 'إنشاء فاتورة' }}
        </button>

        <div v-if="invoiceResult" class="bg-[#f8f6fc] border border-purple-100 rounded-xl p-3 space-y-2 text-xs">
          <p>رقم العملية: <span class="font-mono font-semibold">{{ invoiceResult.transactionId }}</span></p>
          <p>الحالة: <span class="font-semibold text-[#4c2483]">{{ invoiceResult.status }}</span></p>
          <button
            v-if="invoiceResult.link"
            @click="openPaymentLink(invoiceResult.link)"
            class="w-full py-2.5 rounded-full bg-[#4c2483] text-white text-xs font-bold"
          >
            فتح رابط الدفع
          </button>
          <textarea
            v-if="invoiceResult.qr"
            readonly
            rows="3"
            class="w-full bg-white border border-purple-100 rounded-lg p-2 font-mono text-[11px]"
          >{{ invoiceResult.qr }}</textarea>
        </div>
      </section>

      <!-- تبويب Pay Invoice -->
      <section v-if="activeTab === 'pay'" class="bg-white rounded-2xl p-4 shadow-sm border border-purple-100 space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-bold text-slate-800">اختبار دفع فاتورة (Pay Invoice)</h2>
          <button @click="activeTab = 'home'" class="text-xs text-[#4c2483] font-semibold">رجوع</button>
        </div>
        <input v-model="payRrn" type="text" placeholder="RRN (مرجع خارجي)" class="w-full bg-[#f8f6fc] border border-purple-100 rounded-xl px-3 py-2.5 text-sm" />
        <div class="grid grid-cols-2 gap-2.5">
          <input v-model="payTxId" type="text" placeholder="transactionId" class="bg-[#f8f6fc] border border-purple-100 rounded-xl px-3 py-2.5 text-sm" />
          <input v-model="payMobile" type="text" placeholder="+963..." class="bg-[#f8f6fc] border border-purple-100 rounded-xl px-3 py-2.5 text-sm" />
        </div>
        <select v-model="payStatus" class="w-full bg-[#f8f6fc] border border-purple-100 rounded-xl px-3 py-2.5 text-sm">
          <option value="SUCCESS">SUCCESS</option>
          <option value="FAILED">FAILED</option>
        </select>
        <button
          :disabled="loading || !payRrn || !payMobile"
          @click="submitPayInvoice"
          class="w-full py-3 rounded-full bg-[#4c2483] hover:bg-[#3c1b69] text-white text-sm font-bold disabled:opacity-50"
        >
          إرسال Pay Invoice
        </button>
        <pre v-if="payResult" class="bg-[#f8f6fc] border border-purple-100 rounded-xl p-3 text-[11px] overflow-x-auto">{{ JSON.stringify(payResult, null, 2) }}</pre>
      </section>

      <!-- تبويب السجل -->
      <section v-if="activeTab === 'logs'" class="bg-white rounded-2xl p-4 shadow-sm border border-purple-100 space-y-2.5">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-bold text-slate-800">سجل الجلسة</h2>
          <button @click="activeTab = 'home'" class="text-xs text-[#4c2483] font-semibold">رجوع</button>
        </div>
        <p v-if="!history.length" class="text-xs text-slate-400 py-4 text-center">لا توجد عمليات بعد في هذه الجلسة.</p>
        <div
          v-for="item in history"
          :key="item.id"
          class="flex items-center justify-between bg-[#f8f6fc] rounded-xl px-3 py-2.5 text-xs"
        >
          <div>
            <p class="font-bold text-slate-800">{{ item.title }}</p>
            <p class="text-slate-500 font-mono">{{ item.detail }}</p>
          </div>
          <span class="text-[11px] text-slate-400">{{ item.time }}</span>
        </div>
      </section>
    </main>

    <!-- شريط تنقل سفلي -->
    <nav class="fixed bottom-0 inset-x-0 bg-white border-t border-purple-100 px-4 py-2.5">
      <div class="max-w-md mx-auto grid grid-cols-3 text-center text-xs font-semibold">
        <button @click="activeTab = 'home'" :class="activeTab === 'home' ? 'text-[#4c2483]' : 'text-slate-400'">
          الرئيسية
        </button>
        <button @click="activeTab = 'invoice'" :class="activeTab === 'invoice' ? 'text-[#4c2483]' : 'text-slate-400'">
          الفواتير
        </button>
        <button @click="activeTab = 'pay'" :class="activeTab === 'pay' ? 'text-[#4c2483]' : 'text-slate-400'">
          الدفع
        </button>
      </div>
    </nav>
  </div>
</template>
