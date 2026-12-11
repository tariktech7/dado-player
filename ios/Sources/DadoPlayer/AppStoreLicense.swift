import StoreKit
import UIKit
import DadoBridge

private let licenseProductID = "com.tarik.dadoplayer.unlock"
private let trialProductID = "com.tarik.dadoplayer.trial7"

@MainActor
final class AppStoreLicense {
    static let shared = AppStoreLicense()
    private var product: Product?
    private var trial: Product?
    private var updates: Task<Void, Never>?
    private var foreground: Task<Void, Never>?
    private var working = false

    nonisolated static var configured: Bool {
        Bundle.main.object(forInfoDictionaryKey: "DadoAppStorePurchases") as? Bool == true
    }

    private func publish(_ state: Int32, until: Int64 = 0, message: Int32 = 0) {
        (product?.displayPrice ?? "").withCString {
            dado_app_store_state(state, until, $0, message)
        }
    }

    private func loadProducts() async {
        guard let products = try? await Product.products(for: [licenseProductID, trialProductID]) else { return }
        product = products.first { $0.id == licenseProductID && $0.type == .nonConsumable && $0.price > 0 }
        trial = products.first { $0.id == trialProductID && $0.type == .nonConsumable && $0.price == 0 }
    }

    private func start() async {
        guard updates == nil else { return }
        updates = Task {
            for await result in Transaction.updates {
                guard case .verified(let transaction) = result,
                      [licenseProductID, trialProductID].contains(transaction.productID) else { continue }
                await refresh()
                await transaction.finish()
            }
        }
        foreground = Task {
            for await _ in NotificationCenter.default.notifications(named: UIApplication.didBecomeActiveNotification) {
                if !working { await refresh() }
            }
        }
        // Existing purchases must remain usable, even if the price catalog is offline.
        await refresh()
        await loadProducts()
        await refresh()
    }

    private func refresh(message: Int32 = 0) async {
        if let result = await Transaction.currentEntitlement(for: licenseProductID),
           case .verified(let transaction) = result, transaction.revocationDate == nil {
            publish(3, message: message)
            return
        }
        if let result = await Transaction.currentEntitlement(for: trialProductID),
           case .verified(let transaction) = result, transaction.revocationDate == nil {
            let ends = Int64(transaction.originalPurchaseDate.timeIntervalSince1970) + 7 * 86400
            publish(2, until: ends, message: message)
            return
        }
        publish(trial != nil && product != nil ? 5 : 4, message: message)
    }

    private func buy(trial isTrial: Bool) async {
        if product == nil || (isTrial && trial == nil) { await loadProducts() }
        // Show the subsequent paid price before allowing the free trial to start.
        guard let offer = isTrial ? (product == nil ? nil : trial) : product else {
            await refresh(message: 4)
            return
        }
        do {
            switch try await offer.purchase() {
            case .success(.verified(let transaction)):
                guard transaction.productID == offer.id else { await refresh(message: 4); return }
                await refresh()
                await transaction.finish()
            case .success(.unverified):
                await refresh(message: 4)
            case .pending:
                await refresh(message: 2)
            case .userCancelled:
                await refresh()
            @unknown default:
                await refresh(message: 4)
            }
        } catch { await refresh(message: 4) }
    }

    func action(_ action: Int32) async {
        guard Self.configured, !working else { return }
        working = true
        defer { working = false }
        switch action {
        case 0:
            await start()
        case 1:
            await buy(trial: false)
        case 2:
            do {
                try await AppStore.sync()
                await loadProducts()
                await refresh()
            } catch { await refresh(message: 4) }
        case 3:
            await buy(trial: true)
        default:
            await refresh()
        }
    }
}

@_cdecl("dado_host_store_enabled")
func dadoHostStoreEnabled() -> Int32 {
    AppStoreLicense.configured ? 1 : 0
}

@_cdecl("dado_host_store_action")
func dadoHostStoreAction(_ action: Int32) {
    Task { @MainActor in await AppStoreLicense.shared.action(action) }
}
